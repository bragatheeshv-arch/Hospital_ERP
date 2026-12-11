import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import {
  API_V1,
  AUTH_EVENTS,
  clearClientSession,
  getAccessToken,
  http,
  setAccessToken,
} from '@/api/client';
import { authApi } from '@/services/auth';
import type { AuthStatus, LoginResponse, UserSession } from '@/types/api';

/**
 * Session authority for the app.
 *
 * The access token is owned by `src/api/client.ts` (memory + sessionStorage).
 * This provider owns the *user* and the *current branch*: it hydrates them on
 * boot from `GET /api/v1/auth/me`, re-hydrates after a silent token refresh,
 * and collapses to `unauthenticated` when the transport reports a dead
 * session. Nothing else in the app reads the token store directly.
 */

const SESSION_USER_KEY = 'merp.session_user';
const CURRENT_BRANCH_KEY = 'merp.currentBranch';
const SUPER_ADMIN = 'SUPER_ADMIN';

export interface AuthContextValue {
  status: AuthStatus;
  user: UserSession | null;
  currentBranchId: number | null;
  isAuthenticated: boolean;
  login: (email: string, password: string) => Promise<UserSession>;
  logout: () => Promise<void>;
  refreshUser: () => Promise<UserSession | null>;
  setCurrentBranchId: (branchId: number | null) => void;
  /** Alias kept for the BranchSelector contract. */
  selectBranch: (branchId: number | null) => void;
  hasRole: (code: string) => boolean;
  hasAnyRole: (codes: readonly string[]) => boolean;
  hasPermission: (code: string) => boolean;
  canAccessBranch: (branchId: number) => boolean;
  /**
   * Mirror of backend `SecurityUtils.requireDefaultBranch()`: the home
   * branch, else the first assigned branch, else throws
   * `No branch assigned to your account`. There is deliberately no
   * SUPER_ADMIN bypass here — the backend throws too when a super admin
   * has neither a home branch nor an assignment. UI rendering should use
   * the nullable `currentBranchId`; reserve this for action boundaries
   * that genuinely require a branch.
   */
  requireDefaultBranch: () => number;
}

const AuthContext = createContext<AuthContextValue | null>(null);

/* ------------------------------------------------------------------ */
/* Persistence helpers                                                 */
/* ------------------------------------------------------------------ */

function isUserSession(value: unknown): value is UserSession {
  if (typeof value !== 'object' || value === null) return false;
  const candidate = value as Partial<UserSession>;
  return (
    typeof candidate.id === 'number' &&
    typeof candidate.email === 'string' &&
    typeof candidate.fullName === 'string' &&
    Array.isArray(candidate.roles) &&
    Array.isArray(candidate.permissions) &&
    Array.isArray(candidate.branchIds)
  );
}

function readStoredUser(): UserSession | null {
  try {
    const raw = window.sessionStorage.getItem(SESSION_USER_KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    return isUserSession(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function persistUser(user: UserSession | null): void {
  try {
    if (user) {
      window.sessionStorage.setItem(SESSION_USER_KEY, JSON.stringify(user));
    } else {
      window.sessionStorage.removeItem(SESSION_USER_KEY);
    }
  } catch {
    // Storage can be unavailable; the in-memory state still drives the session.
  }
}

function readStoredBranch(): number | null {
  try {
    const raw = window.localStorage.getItem(CURRENT_BRANCH_KEY);
    if (!raw) return null;
    const parsed = Number.parseInt(raw, 10);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
  } catch {
    return null;
  }
}

function persistBranch(branchId: number | null): void {
  try {
    if (branchId === null) {
      window.localStorage.removeItem(CURRENT_BRANCH_KEY);
    } else {
      window.localStorage.setItem(CURRENT_BRANCH_KEY, String(branchId));
    }
  } catch {
    // Non-fatal: the branch still lives in React state for this tab.
  }
}

function isSuperAdmin(user: UserSession): boolean {
  return user.roles.includes(SUPER_ADMIN);
}

function mayUseBranch(user: UserSession, branchId: number): boolean {
  return isSuperAdmin(user) || user.branchIds.includes(branchId);
}

/**
 * Stored branch wins only when it is still accessible; otherwise fall back to
 * the home branch, then the first assignment, then "no branch" (super admins
 * can legitimately operate with no branch pinned).
 */
function resolveBranchId(user: UserSession, stored: number | null): number | null {
  if (stored !== null && mayUseBranch(user, stored)) {
    return stored;
  }
  if (
    user.homeBranchId !== null &&
    user.homeBranchId !== undefined &&
    mayUseBranch(user, user.homeBranchId)
  ) {
    return user.homeBranchId;
  }
  return user.branchIds[0] ?? null;
}

/* ------------------------------------------------------------------ */
/* Single-flight `/auth/me` — StrictMode double-mounts this provider.  */
/* ------------------------------------------------------------------ */

let meRequest: Promise<UserSession> | null = null;

function fetchMe(): Promise<UserSession> {
  if (!meRequest) {
    const request = http
      .get<UserSession>(`${API_V1}/auth/me`)
      .finally(() => {
        if (meRequest === request) meRequest = null;
      });
    meRequest = request;
  }
  return meRequest;
}

/* ------------------------------------------------------------------ */
/* Provider                                                            */
/* ------------------------------------------------------------------ */

export function AuthProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<AuthStatus>(() =>
    getAccessToken() ? 'loading' : 'unauthenticated',
  );
  const [user, setUser] = useState<UserSession | null>(() =>
    getAccessToken() ? readStoredUser() : null,
  );
  const [currentBranchId, setCurrentBranchIdState] = useState<number | null>(() =>
    getAccessToken() ? readStoredBranch() : null,
  );

  const applyUser = useCallback((nextUser: UserSession) => {
    const resolvedBranch = resolveBranchId(nextUser, readStoredBranch());
    setUser(nextUser);
    persistUser(nextUser);
    setCurrentBranchIdState(resolvedBranch);
    persistBranch(resolvedBranch);
  }, []);

  const clearSession = useCallback(() => {
    clearClientSession();
    persistUser(null);
    persistBranch(null);
    setUser(null);
    setCurrentBranchIdState(null);
    setStatus('unauthenticated');
  }, []);

  /* Boot: restore from token, or drop to unauthenticated. */
  useEffect(() => {
    let active = true;

    if (!getAccessToken()) {
      persistUser(null);
      setStatus('unauthenticated');
      return () => {
        active = false;
      };
    }

    setStatus('loading');
    fetchMe()
      .then((me) => {
        if (!active) return;
        applyUser(me);
        setStatus('authenticated');
      })
      .catch(() => {
        if (!active) return;
        clearSession();
      });

    return () => {
      active = false;
    };
  }, [applyUser, clearSession]);

  /* Transport events: silent refresh succeeded, or the session died. */
  useEffect(() => {
    const onTokenRefreshed = (event: Event) => {
      const detail = (event as CustomEvent<LoginResponse>).detail;
      if (!detail?.user) return;
      applyUser(detail.user);
      setStatus('authenticated');
    };

    const onSessionExpired = () => {
      clearSession();
    };

    window.addEventListener(AUTH_EVENTS.tokenRefreshed, onTokenRefreshed);
    window.addEventListener(AUTH_EVENTS.sessionExpired, onSessionExpired);

    return () => {
      window.removeEventListener(AUTH_EVENTS.tokenRefreshed, onTokenRefreshed);
      window.removeEventListener(AUTH_EVENTS.sessionExpired, onSessionExpired);
    };
  }, [applyUser, clearSession]);

  const login = useCallback(
    async (email: string, password: string): Promise<UserSession> => {
      const response = await authApi.login({ email: email.trim(), password });
      setAccessToken(response.accessToken);
      applyUser(response.user);
      setStatus('authenticated');
      return response.user;
    },
    [applyUser],
  );

  const logout = useCallback(async (): Promise<void> => {
    try {
      await authApi.logout();
    } catch {
      // The server session may already be gone; local state is authoritative.
    }
    clearSession();
  }, [clearSession]);

  const refreshUser = useCallback(async (): Promise<UserSession | null> => {
    if (!getAccessToken()) return null;
    try {
      const me = await fetchMe();
      applyUser(me);
      setStatus('authenticated');
      return me;
    } catch {
      return null;
    }
  }, [applyUser]);

  const setCurrentBranchId = useCallback(
    (branchId: number | null) => {
      if (branchId !== null && user && !mayUseBranch(user, branchId)) {
        return;
      }
      setCurrentBranchIdState(branchId);
      persistBranch(branchId);
    },
    [user],
  );

  const roleSet = useMemo(() => new Set(user?.roles ?? []), [user]);
  const permissionSet = useMemo(() => new Set(user?.permissions ?? []), [user]);

  const hasRole = useCallback((code: string) => roleSet.has(code), [roleSet]);

  const hasAnyRole = useCallback(
    (codes: readonly string[]) => codes.some((code) => roleSet.has(code)),
    [roleSet],
  );

  const hasPermission = useCallback(
    (code: string) => roleSet.has(SUPER_ADMIN) || permissionSet.has(code),
    [roleSet, permissionSet],
  );

  const canAccessBranch = useCallback(
    (branchId: number) => roleSet.has(SUPER_ADMIN) || (user?.branchIds.includes(branchId) ?? false),
    [roleSet, user],
  );

  const requireDefaultBranch = useCallback((): number => {
    if (!user) {
      throw new Error('No branch assigned to your account');
    }
    if (user.homeBranchId !== null && user.homeBranchId !== undefined) {
      return user.homeBranchId;
    }
    const first = user.branchIds[0];
    if (first === undefined) {
      throw new Error('No branch assigned to your account');
    }
    return first;
  }, [user]);

  const value = useMemo<AuthContextValue>(
    () => ({
      status,
      user,
      currentBranchId,
      isAuthenticated: status === 'authenticated',
      login,
      logout,
      refreshUser,
      setCurrentBranchId,
      selectBranch: setCurrentBranchId,
      hasRole,
      hasAnyRole,
      hasPermission,
      canAccessBranch,
      requireDefaultBranch,
    }),
    [
      status,
      user,
      currentBranchId,
      login,
      logout,
      refreshUser,
      setCurrentBranchId,
      hasRole,
      hasAnyRole,
      hasPermission,
      canAccessBranch,
      requireDefaultBranch,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used inside an AuthProvider');
  }
  return context;
}
