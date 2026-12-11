import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { useAuth } from '@/context/AuthContext';
import { LoadingState } from '@/components/LoadingState';

/**
 * Route gate for authenticated areas.
 *
 * - `status: 'loading'` renders the shared loading screen while `/auth/me`
 *   resolves, so a hard refresh on a deep link does not bounce to /login.
 * - Unauthenticated visitors are sent to /login with the attempted path in
 *   `state.from`, which Login uses to restore the deep link after sign-in.
 * - `roles` passes on any-of; `permissions` passes on any-of. Passing both
 *   requires both checks to succeed.
 */
export interface ProtectedRouteProps {
  roles?: readonly string[];
  permissions?: readonly string[];
}

export function ProtectedRoute({ roles, permissions }: ProtectedRouteProps) {
  const { status, hasAnyRole, hasPermission } = useAuth();
  const location = useLocation();

  if (status === 'loading') {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 px-6">
        <div className="w-full max-w-sm">
          <LoadingState label="Restoring session…" />
        </div>
      </div>
    );
  }

  if (status === 'unauthenticated') {
    return (
      <Navigate
        to="/login"
        replace
        state={{ from: `${location.pathname}${location.search}${location.hash}` }}
      />
    );
  }

  if (roles && roles.length > 0 && !hasAnyRole(roles)) {
    return <Navigate to="/unauthorized" replace />;
  }

  if (permissions && permissions.length > 0 && !permissions.some((code) => hasPermission(code))) {
    return <Navigate to="/unauthorized" replace />;
  }

  return <Outlet />;
}
