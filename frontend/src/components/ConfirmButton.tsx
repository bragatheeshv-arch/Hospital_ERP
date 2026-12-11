import { useState, type ReactNode } from 'react';
import { cn } from '../utils/cn';
import { extractErrorMessage } from '../utils/errors';
import { ConfirmationDialog } from './ConfirmationDialog';
import { ProtectedAction } from './ProtectedAction';

export interface ConfirmButtonProps {
  label: ReactNode;
  onConfirm: () => void | Promise<void>;
  title: string;
  message: string;
  destructive?: boolean;
  permission?: string;
  className?: string;
  disabled?: boolean;
  confirmLabel?: string;
  cancelLabel?: string;
}

export function ConfirmButton({
  label,
  onConfirm,
  title,
  message,
  destructive = false,
  permission,
  className,
  disabled = false,
  confirmLabel,
  cancelLabel,
}: ConfirmButtonProps) {
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const close = () => {
    if (loading) return;
    setOpen(false);
    setError(null);
  };

  const handleConfirm = async () => {
    setLoading(true);
    setError(null);
    try {
      await onConfirm();
      setOpen(false);
    } catch (cause) {
      setError(extractErrorMessage(cause));
    } finally {
      setLoading(false);
    }
  };

  return (
    <ProtectedAction permission={permission}>
      <button
        type="button"
        disabled={disabled}
        onClick={() => {
          setError(null);
          setOpen(true);
        }}
        className={cn(
          destructive
            ? 'inline-flex items-center justify-center gap-2 rounded-lg border border-red-200 bg-white px-3 py-1.5 text-sm font-medium text-red-700 transition-colors hover:bg-red-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500/40 disabled:cursor-not-allowed disabled:opacity-60'
            : 'btn-secondary',
          className,
        )}
      >
        {label}
      </button>

      <ConfirmationDialog
        open={open}
        onClose={close}
        onConfirm={() => {
          void handleConfirm();
        }}
        title={title}
        message={error ?? message}
        confirmLabel={confirmLabel}
        cancelLabel={cancelLabel}
        destructive={destructive}
        loading={loading}
      />
    </ProtectedAction>
  );
}

export default ConfirmButton;
