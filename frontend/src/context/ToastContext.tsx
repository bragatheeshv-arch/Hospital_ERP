import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { AlertCircle, CheckCircle2, Info, X } from 'lucide-react';
import { cn } from '@/utils/cn';

/**
 * Global toast queue.
 *
 * Toasts stack top-right, auto-dismiss after 4s, and never grow past four
 * visible at once — a burst of mutation failures must not bury the page.
 * Announcements use `role="status"` so screen readers pick them up without
 * stealing focus.
 */

export type ToastType = 'success' | 'error' | 'info';

export interface ToastInput {
  type: ToastType;
  message: string;
  /** Override the 4s default; 0 keeps the toast until dismissed. */
  duration?: number;
}

export interface ToastItem extends ToastInput {
  id: string;
}

export interface ToastContextValue {
  toasts: ToastItem[];
  push: (toast: ToastInput) => string;
  dismiss: (id: string) => void;
  success: (message: string, duration?: number) => string;
  error: (message: string, duration?: number) => string;
  info: (message: string, duration?: number) => string;
}

const MAX_VISIBLE = 4;
const DEFAULT_DURATION = 4_000;

const ToastContext = createContext<ToastContextValue | null>(null);

const TONE_STYLES: Record<ToastType, string> = {
  success: 'border-emerald-200 bg-white',
  error: 'border-red-200 bg-white',
  info: 'border-slate-200 bg-white',
};

const TONE_ICON_STYLES: Record<ToastType, string> = {
  success: 'text-emerald-600',
  error: 'text-red-600',
  info: 'text-blue-600',
};

const TONE_ICONS = {
  success: CheckCircle2,
  error: AlertCircle,
  info: Info,
} as const;

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  const sequence = useRef(0);

  const dismiss = useCallback((id: string) => {
    const timer = timers.current.get(id);
    if (timer !== undefined) {
      clearTimeout(timer);
      timers.current.delete(id);
    }
    setToasts((current) => current.filter((toast) => toast.id !== id));
  }, []);

  const push = useCallback(
    (toast: ToastInput): string => {
      sequence.current += 1;
      const id = `toast-${Date.now()}-${sequence.current}`;
      const item: ToastItem = { ...toast, id };

      setToasts((current) => [...current, item].slice(-MAX_VISIBLE));

      const duration = toast.duration ?? DEFAULT_DURATION;
      if (duration > 0) {
        timers.current.set(
          id,
          setTimeout(() => dismiss(id), duration),
        );
      }

      return id;
    },
    [dismiss],
  );

  const success = useCallback(
    (message: string, duration?: number) => push({ type: 'success', message, duration }),
    [push],
  );
  const error = useCallback(
    (message: string, duration?: number) => push({ type: 'error', message, duration }),
    [push],
  );
  const info = useCallback(
    (message: string, duration?: number) => push({ type: 'info', message, duration }),
    [push],
  );

  /* Timers are the only side channel; clear them with the provider. */
  useEffect(() => {
    const activeTimers = timers.current;
    return () => {
      activeTimers.forEach((timer) => clearTimeout(timer));
      activeTimers.clear();
    };
  }, []);

  const value = useMemo<ToastContextValue>(
    () => ({ toasts, push, dismiss, success, error, info }),
    [toasts, push, dismiss, success, error, info],
  );

  return (
    <ToastContext.Provider value={value}>
      {children}

      <div
        aria-live="polite"
        aria-atomic="false"
        className="pointer-events-none fixed right-4 top-4 z-[100] flex w-[calc(100%-2rem)] max-w-sm flex-col gap-2"
      >
        {toasts.map((toast) => {
          const Icon = TONE_ICONS[toast.type];
          return (
            <div
              key={toast.id}
              role="status"
              className={cn(
                'pointer-events-auto flex items-start gap-3 rounded-lg border px-4 py-3 shadow-lg shadow-slate-900/5',
                TONE_STYLES[toast.type],
              )}
            >
              <Icon
                className={cn('mt-0.5 h-5 w-5 shrink-0', TONE_ICON_STYLES[toast.type])}
                aria-hidden="true"
              />
              <p className="flex-1 text-sm leading-5 text-slate-700">{toast.message}</p>
              <button
                type="button"
                onClick={() => dismiss(toast.id)}
                className="-m-1 rounded p-1 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-600"
                aria-label="Dismiss notification"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          );
        })}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast(): ToastContextValue {
  const context = useContext(ToastContext);
  if (!context) {
    throw new Error('useToast must be used inside a ToastProvider');
  }
  return context;
}
