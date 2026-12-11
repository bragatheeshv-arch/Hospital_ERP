import { format, isValid, parseISO } from 'date-fns';

const DEFAULT_LOCALE = 'en-US';

export type DateInput = string | number | Date | null | undefined;

function toDate(value: DateInput): Date | null {
  if (value === null || value === undefined || value === '') return null;
  const date = value instanceof Date ? value : typeof value === 'number' ? new Date(value) : parseISO(value);
  return isValid(date) ? date : null;
}

/**
 * Format a money value as currency. Backend `BigDecimal` values arrive as
 * strings sometimes and numbers other times, so both are accepted.
 */
export function formatCurrency(
  value: number | string | null | undefined,
  currency = 'USD',
  locale = DEFAULT_LOCALE,
): string {
  if (value === null || value === undefined || value === '') return '—';
  const amount = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(amount)) return '—';

  try {
    return new Intl.NumberFormat(locale, {
      style: 'currency',
      currency,
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(amount);
  } catch {
    return `${amount.toFixed(2)} ${currency}`;
  }
}

/** `2026-02-14` -> `Feb 14, 2026`. Invalid/empty input -> `—`. */
export function formatDate(value: DateInput, pattern = 'MMM d, yyyy'): string {
  const date = toDate(value);
  return date ? format(date, pattern) : '—';
}

/** `2026-02-14T09:30:00Z` -> `Feb 14, 2026, 9:30 AM`. */
export function formatDateTime(value: DateInput): string {
  return formatDate(value, 'MMM d, yyyy, h:mm a');
}

/** `2026-02-14T09:30:00Z` -> `9:30 AM`. */
export function formatTime(value: DateInput): string {
  return formatDate(value, 'h:mm a');
}

/** `09:30:00` (LocalTime) -> `9:30 AM`, without inventing a date. */
export function formatClockTime(value: string | null | undefined): string {
  if (!value) return '—';
  const match = /^(\d{1,2}):(\d{2})(?::\d{2})?$/.exec(value);
  if (!match) return value;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (Number.isNaN(hours) || Number.isNaN(minutes)) return value;
  const period = hours >= 12 ? 'PM' : 'AM';
  const normalized = hours % 12 === 0 ? 12 : hours % 12;
  return `${normalized}:${String(minutes).padStart(2, '0')} ${period}`;
}

export function formatNumber(
  value: number | string | null | undefined,
  options: Intl.NumberFormatOptions = {},
  locale = DEFAULT_LOCALE,
): string {
  if (value === null || value === undefined || value === '') return '—';
  const amount = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(amount)) return '—';
  return new Intl.NumberFormat(locale, options).format(amount);
}

/** Ratio (0.256) -> `26%`. */
export function formatPercent(value: number | null | undefined, fractionDigits = 0): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  return `${(value * 100).toFixed(fractionDigits)}%`;
}

/** `IN_CONSULTATION` -> `In consultation`. */
export function humanize(value: string | null | undefined): string {
  if (!value) return '—';
  const words = value.replace(/[_-]+/g, ' ').trim().toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** `Priya Nair` -> `PN`. Max two letters. */
export function initials(name: string | null | undefined): string {
  if (!name) return '?';
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

/** Value for `<input type="date">` (`yyyy-MM-dd`). */
export function toDateInputValue(value: DateInput): string {
  const date = toDate(value);
  return date ? format(date, 'yyyy-MM-dd') : '';
}

/** `HH:mm` value for `<input type="time">`. */
export function toTimeInputValue(value: string | null | undefined): string {
  if (!value) return '';
  const match = /^(\d{1,2}):(\d{2})/.exec(value);
  if (!match) return '';
  return `${String(Number(match[1])).padStart(2, '0')}:${match[2]}`;
}

export function formatFileSize(bytes: number | null | undefined): string {
  if (bytes === null || bytes === undefined || !Number.isFinite(bytes)) return '—';
  if (bytes < 1024) return `${bytes} B`;
  const units = ['KB', 'MB', 'GB', 'TB'];
  let size = bytes / 1024;
  let unit = 0;
  while (size >= 1024 && unit < units.length - 1) {
    size /= 1024;
    unit += 1;
  }
  return `${size.toFixed(size >= 10 ? 0 : 1)} ${units[unit]}`;
}
