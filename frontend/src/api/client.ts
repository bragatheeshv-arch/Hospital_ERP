import axios, {
  AxiosHeaders,
  type AxiosError,
  type AxiosRequestConfig,
  type AxiosResponse,
  type InternalAxiosRequestConfig,
} from 'axios';
import type { ApiError, ApiResponse, LoginResponse } from '@/types/api';

/**
 * Axios transport.
 *
 * - `baseURL` comes from `VITE_API_BASE_URL` (default http://localhost:8080).
 * - Request interceptor attaches the in-memory Bearer token.
 * - Response interceptor unwraps the `ApiResponse` envelope so callers get
 *   the inner payload (or a typed `ApiClientError`).
 * - A single 401 triggers one silent refresh (`POST /api/v1/auth/refresh`,
 *   refresh cookie + credentials), then the original request is retried.
 *   Concurrent 401s share the same refresh promise. Failure clears the token
 *   and sends the browser to /login.
 *
 * Content-Type is intentionally not pinned on the instance: axios serialises
 * plain objects as `application/json` and lets the browser set the multipart
 * boundary for `FormData` uploads. Pinning JSON here would corrupt uploads.
 */

export const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL ?? 'http://localhost:8080').replace(
  /\/+$/,
  '',
);

export const API_V1 = '/api/v1';

const TOKEN_STORAGE_KEY = 'merp.access_token';

export const AUTH_EVENTS = {
  /** Fired when a refresh succeeded; detail is a `LoginResponse`. */
  tokenRefreshed: 'merp:token-refreshed',
  /** Fired when a session could not be restored. */
  sessionExpired: 'merp:session-expired',
} as const;

/* ------------------------------------------------------------------ */
/* Token store (memory + sessionStorage mirror)                        */
/* ------------------------------------------------------------------ */

let accessToken: string | null = null;

function readStoredToken(): string | null {
  try {
    return window.sessionStorage.getItem(TOKEN_STORAGE_KEY);
  } catch {
    return null;
  }
}

try {
  accessToken = readStoredToken();
} catch {
  accessToken = null;
}

export function getAccessToken(): string | null {
  return accessToken;
}

export function setAccessToken(token: string | null): void {
  accessToken = token;
  try {
    if (token) {
      window.sessionStorage.setItem(TOKEN_STORAGE_KEY, token);
    } else {
      window.sessionStorage.removeItem(TOKEN_STORAGE_KEY);
    }
  } catch {
    // Storage can be unavailable (private mode / embedded webviews); the
    // in-memory copy still drives the session for this tab.
  }
}

/* ------------------------------------------------------------------ */
/* Typed error                                                         */
/* ------------------------------------------------------------------ */

export class ApiClientError extends Error {
  readonly code: string;
  readonly status?: number;
  readonly fieldErrors: Record<string, string>;

  constructor(error: ApiError, status?: number) {
    super(error.message || 'Request failed');
    this.name = 'ApiClientError';
    this.code = error.code || 'UNKNOWN_ERROR';
    this.status = status;
    this.fieldErrors = error.fieldErrors ?? {};
  }
}

function toApiClientError(error: AxiosError<unknown>): ApiClientError {
  const envelope = error.response?.data;

  if (isApiEnvelope(envelope) && envelope.error) {
    return new ApiClientError(envelope.error, error.response?.status);
  }

  if (error.code === 'ECONNABORTED' || error.code === 'ETIMEDOUT') {
    return new ApiClientError(
      { code: 'TIMEOUT', message: 'The request timed out. Please try again.' },
      error.response?.status,
    );
  }

  if (!error.response) {
    return new ApiClientError({
      code: 'NETWORK_ERROR',
      message: 'Cannot reach the server. Check your connection and try again.',
    });
  }

  return new ApiClientError(
    {
      code: `HTTP_${error.response.status}`,
      message: error.message || 'The request failed.',
    },
    error.response.status,
  );
}

function isApiEnvelope(value: unknown): value is ApiResponse<unknown> {
  return (
    typeof value === 'object' &&
    value !== null &&
    'success' in value &&
    typeof (value as { success?: unknown }).success === 'boolean'
  );
}

/* ------------------------------------------------------------------ */
/* Session refresh (single flight)                                     */
/* ------------------------------------------------------------------ */

let refreshPromise: Promise<LoginResponse | null> | null = null;

export function refreshSession(): Promise<LoginResponse | null> {
  if (!refreshPromise) {
    refreshPromise = axios
      .post<ApiResponse<LoginResponse>>(
        `${API_BASE_URL}${API_V1}/auth/refresh`,
        null,
        {
          withCredentials: true,
          headers: { Accept: 'application/json' },
        },
      )
      .then(({ data }) => {
        if (!data.success || !data.data?.accessToken) {
          return null;
        }
        setAccessToken(data.data.accessToken);
        window.dispatchEvent(
          new CustomEvent<LoginResponse>(AUTH_EVENTS.tokenRefreshed, { detail: data.data }),
        );
        return data.data;
      })
      .catch(() => null)
      .finally(() => {
        refreshPromise = null;
      });
  }

  return refreshPromise;
}

export function clearClientSession(): void {
  setAccessToken(null);
}

let redirectingToLogin = false;

function handleSessionExpired(): void {
  setAccessToken(null);
  window.dispatchEvent(new Event(AUTH_EVENTS.sessionExpired));

  const { pathname } = window.location;
  if (redirectingToLogin || pathname.startsWith('/login')) {
    return;
  }

  redirectingToLogin = true;
  // Full navigation resets every provider/query cache; safer than a partial
  // logout when the refresh cookie is gone.
  window.location.assign('/login');
}

/* ------------------------------------------------------------------ */
/* Instance + interceptors                                             */
/* ------------------------------------------------------------------ */

type RetryableRequestConfig = InternalAxiosRequestConfig & { _retry?: boolean };

export const apiClient = axios.create({
  baseURL: API_BASE_URL,
  withCredentials: true,
  timeout: 30_000,
  headers: { Accept: 'application/json' },
});

apiClient.interceptors.request.use((config) => {
  const token = getAccessToken();
  if (token) {
    config.headers = AxiosHeaders.from(config.headers);
    config.headers.set('Authorization', `Bearer ${token}`);
  }
  return config;
});

apiClient.interceptors.response.use(
  (response: AxiosResponse) => {
    const payload: unknown = response.data;

    if (isApiEnvelope(payload)) {
      if (!payload.success) {
        throw new ApiClientError(
          payload.error ?? { code: 'UNKNOWN_ERROR', message: 'The request failed.' },
          response.status,
        );
      }
      response.data = payload.data;
    }

    return response;
  },
  async (error: AxiosError<unknown>) => {
    const original = error.config as RetryableRequestConfig | undefined;
    const status = error.response?.status;
    const url = original?.url ?? '';
    const isAuthNegotiation =
      url.includes('/auth/login') || url.includes('/auth/refresh') || url.includes('/auth/logout');

    if (status === 401 && original && !original._retry && !isAuthNegotiation) {
      original._retry = true;

      const refreshed = await refreshSession();
      if (refreshed?.accessToken) {
        original.headers = AxiosHeaders.from(original.headers);
        original.headers.set('Authorization', `Bearer ${refreshed.accessToken}`);
        return apiClient.request(original);
      }

      handleSessionExpired();
      return Promise.reject(toApiClientError(error));
    }

    return Promise.reject(toApiClientError(error));
  },
);

/* ------------------------------------------------------------------ */
/* Typed helpers                                                       */
/* ------------------------------------------------------------------ */

export async function get<T>(url: string, config?: AxiosRequestConfig): Promise<T> {
  const response = await apiClient.get<T>(url, config);
  return response.data;
}

export async function post<T>(
  url: string,
  data?: unknown,
  config?: AxiosRequestConfig,
): Promise<T> {
  const response = await apiClient.post<T>(url, data, config);
  return response.data;
}

export async function put<T>(url: string, data?: unknown, config?: AxiosRequestConfig): Promise<T> {
  const response = await apiClient.put<T>(url, data, config);
  return response.data;
}

export async function patch<T>(
  url: string,
  data?: unknown,
  config?: AxiosRequestConfig,
): Promise<T> {
  const response = await apiClient.patch<T>(url, data, config);
  return response.data;
}

export async function del<T>(url: string, config?: AxiosRequestConfig): Promise<T> {
  const response = await apiClient.delete<T>(url, config);
  return response.data;
}

/** Binary download (CSV/PDF/document endpoints). */
export async function download(
  url: string,
  params?: object,
  config?: AxiosRequestConfig,
): Promise<Blob> {
  const response = await apiClient.get<Blob>(url, {
    ...config,
    params,
    responseType: 'blob',
  });
  return response.data;
}

export const http = { get, post, put, patch, del, download };
