import { isAxiosError } from 'axios';
import { ApiClientError } from '@/api/client';
import type { ApiError, ApiResponse } from '@/types/api';

const DEFAULT_MESSAGE = 'Something went wrong. Please try again.';

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : null;
}

function isApiError(value: unknown): value is ApiError {
  const record = asRecord(value);
  return !!record && typeof record.message === 'string';
}

/**
 * Pull a human-readable message from anything a mutation/query might throw:
 * `ApiClientError`, a raw axios error, a plain ApiError, or an Error.
 */
export function extractErrorMessage(error: unknown, fallback = DEFAULT_MESSAGE): string {
  if (error instanceof ApiClientError) {
    return error.message || fallback;
  }

  if (isAxiosError(error)) {
    const envelope = error.response?.data as ApiResponse<unknown> | undefined;
    if (envelope?.error?.message) return envelope.error.message;
    if (error.code === 'ERR_NETWORK') {
      return 'Cannot reach the server. Check your connection and try again.';
    }
    if (error.message) return error.message;
  }

  if (isApiError(error)) {
    return error.message;
  }

  if (error instanceof Error && error.message) {
    return error.message;
  }

  if (typeof error === 'string' && error.trim()) {
    return error;
  }

  return fallback;
}

/** Field-level validation errors keyed by field name, ready for react-hook-form. */
export function extractFieldErrors(error: unknown): Record<string, string> {
  if (error instanceof ApiClientError) {
    return error.fieldErrors;
  }

  if (isAxiosError(error)) {
    const envelope = error.response?.data as ApiResponse<unknown> | undefined;
    return envelope?.error?.fieldErrors ?? {};
  }

  if (isApiError(error)) {
    return error.fieldErrors ?? {};
  }

  return {};
}

export function getApiErrorCode(error: unknown): string | null {
  if (error instanceof ApiClientError) return error.code;
  if (isAxiosError(error)) {
    const envelope = error.response?.data as ApiResponse<unknown> | undefined;
    return envelope?.error?.code ?? null;
  }
  if (isApiError(error)) return error.code;
  return null;
}

export function isUnauthorizedError(error: unknown): boolean {
  return getApiErrorCode(error) === 'AUTHENTICATION_FAILED' || getApiErrorCode(error) === 'TOKEN_EXPIRED';
}

export function isForbiddenError(error: unknown): boolean {
  const code = getApiErrorCode(error);
  return code === 'ACCESS_DENIED' || code === 'BRANCH_ACCESS_DENIED' || code === 'ORGANIZATION_ACCESS_DENIED';
}
