import { cn } from '../utils/cn';
import { humanize } from '../utils/format';

type Tone = 'green' | 'blue' | 'amber' | 'red' | 'slate';

const GREEN = new Set([
  'PAID',
  'COMPLETED',
  'ACTIVE',
  'RELEASED',
  'VERIFIED',
  'APPROVED',
  'PRESENT',
  'ISSUED',
  'DISPENSED',
]);

const BLUE = new Set([
  'SCHEDULED',
  'CONFIRMED',
  'IN_PROGRESS',
  'REQUESTED',
  'PROCESSING',
  'SAMPLE_COLLECTED',
  'PENDING',
  'SUBMITTED',
]);

const AMBER = new Set([
  'PARTIALLY_PAID',
  'PARTIALLY_DISPENSED',
  'CHECKED_IN',
  'LATE',
  'ON_LEAVE',
  'DRAFT',
]);

const RED = new Set([
  'CANCELLED',
  'REJECTED',
  'NO_SHOW',
  'FAILED',
  'TERMINATED',
  'ABSENT',
  'EXPIRED',
  'CRITICAL',
]);

const toneClasses: Record<Tone, { pill: string; dot: string }> = {
  green: { pill: 'bg-emerald-50 text-emerald-700 ring-emerald-600/20', dot: 'bg-emerald-500' },
  blue: { pill: 'bg-blue-50 text-blue-700 ring-blue-600/20', dot: 'bg-blue-500' },
  amber: { pill: 'bg-amber-50 text-amber-800 ring-amber-600/20', dot: 'bg-amber-500' },
  red: { pill: 'bg-red-50 text-red-700 ring-red-600/20', dot: 'bg-red-500' },
  slate: { pill: 'bg-slate-100 text-slate-600 ring-slate-500/20', dot: 'bg-slate-400' },
};

function toneFor(status: string): Tone {
  const key = status.trim().toUpperCase().replace(/[\s-]+/g, '_');
  if (GREEN.has(key)) return 'green';
  if (BLUE.has(key)) return 'blue';
  if (AMBER.has(key)) return 'amber';
  if (RED.has(key)) return 'red';
  return 'slate';
}

export interface StatusBadgeProps {
  status: string;
  label?: string;
  className?: string;
}

export function StatusBadge({ status, label, className }: StatusBadgeProps) {
  const tone = toneFor(status);
  const classes = toneClasses[tone];
  const text = label ?? humanize(status);

  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset',
        classes.pill,
        className,
      )}
    >
      <span className={cn('h-1.5 w-1.5 shrink-0 rounded-full', classes.dot)} aria-hidden="true" />
      {text}
    </span>
  );
}

export default StatusBadge;
