import { createElement, isValidElement, type ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';
import { cn } from '../utils/cn';

export type DashboardCardTone = 'default' | 'success' | 'warning' | 'danger' | 'info';

export interface DashboardCardProps {
  title: string;
  value: string | number;
  hint?: string;
  /** A Lucide component (`icon={Users}`) or a ready element (`icon={<Users />}`). */
  icon?: LucideIcon | ReactNode;
  tone?: DashboardCardTone;
  loading?: boolean;
}

const toneStyles: Record<DashboardCardTone, { chip: string; value: string }> = {
  default: { chip: 'bg-slate-100 text-slate-600', value: 'text-slate-900' },
  success: { chip: 'bg-emerald-50 text-emerald-600', value: 'text-slate-900' },
  warning: { chip: 'bg-amber-50 text-amber-600', value: 'text-slate-900' },
  danger: { chip: 'bg-red-50 text-red-600', value: 'text-slate-900' },
  info: { chip: 'bg-blue-50 text-blue-600', value: 'text-slate-900' },
};

function renderIcon(icon: LucideIcon | ReactNode): ReactNode {
  if (!icon) return null;
  if (isValidElement(icon)) return icon;
  return createElement(icon as LucideIcon, { className: 'h-5 w-5', strokeWidth: 1.75 });
}

export function DashboardCard({
  title,
  value,
  hint,
  icon,
  tone = 'default',
  loading = false,
}: DashboardCardProps) {
  const styles = toneStyles[tone];
  const displayValue = typeof value === 'number' ? value.toLocaleString() : value;
  const iconNode = renderIcon(icon);

  return (
    <div className="rounded-lg border border-slate-200 bg-white p-5 shadow-sm">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="truncate text-sm font-medium text-slate-500">{title}</p>

          {loading ? (
            <div className="mt-2 space-y-2" aria-hidden="true">
              <div className="skeleton h-7 w-24 motion-reduce:animate-none" />
              <div className="skeleton h-3 w-32 motion-reduce:animate-none" />
            </div>
          ) : (
            <p className={cn('mt-1 text-2xl font-semibold tracking-tight tabular-nums', styles.value)}>
              {displayValue}
            </p>
          )}

          {!loading && hint ? (
            <p className="mt-1 truncate text-xs text-slate-500">{hint}</p>
          ) : null}
        </div>

        {iconNode ? (
          <span
            className={cn('inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg', styles.chip)}
            aria-hidden="true"
          >
            {iconNode}
          </span>
        ) : null}
      </div>

      {loading ? <span className="sr-only">Loading {title}</span> : null}
    </div>
  );
}

export default DashboardCard;
