import { AlertTriangle, RotateCw } from 'lucide-react';
import { extractErrorMessage } from '../utils/errors';

export interface ErrorStateProps {
  title?: string;
  /** Pre-resolved copy; when omitted the `error` object is mined for one. */
  message?: string;
  /** Raw failure (ApiClientError, axios error, Error) accepted for convenience. */
  error?: unknown;
  onRetry?: () => void;
}

export function ErrorState({ title = 'Something went wrong', message, error, onRetry }: ErrorStateProps) {
  const text = message ?? extractErrorMessage(error, 'The request could not be completed.');

  return (
    <div role="alert" className="flex flex-col items-center justify-center px-6 py-12 text-center">
      <span
        className="inline-flex h-11 w-11 items-center justify-center rounded-full bg-red-50 text-red-600"
        aria-hidden="true"
      >
        <AlertTriangle className="h-5 w-5" strokeWidth={1.75} />
      </span>

      <p className="mt-3 text-sm font-medium text-slate-900">{title}</p>
      <p className="mt-1 max-w-sm text-sm text-slate-500">{text}</p>

      {onRetry ? (
        <button type="button" onClick={onRetry} className="btn-secondary btn-sm mt-4">
          <RotateCw className="h-3.5 w-3.5" aria-hidden="true" />
          Try again
        </button>
      ) : null}
    </div>
  );
}

export default ErrorState;
