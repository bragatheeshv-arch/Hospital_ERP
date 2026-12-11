import { Loader2 } from 'lucide-react';

export interface LoadingStateProps {
  label?: string;
  rows?: number;
}

export function LoadingState({ label = 'Loading…', rows = 3 }: LoadingStateProps) {
  return (
    <div role="status" aria-live="polite" className="w-full">
      <div className="flex items-center gap-2 text-sm text-slate-500">
        <Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none" aria-hidden="true" />
        <span>{label}</span>
      </div>

      <div className="mt-3 space-y-2" aria-hidden="true">
        {Array.from({ length: Math.max(1, rows) }).map((_, index) => (
          <div
            key={index}
            className="skeleton h-4 motion-reduce:animate-none"
            style={{ width: `${88 - ((index * 11) % 45)}%` }}
          />
        ))}
      </div>
    </div>
  );
}

export default LoadingState;
