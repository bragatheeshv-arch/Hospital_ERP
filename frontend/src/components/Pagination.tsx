import { ChevronLeft, ChevronRight } from 'lucide-react';
import { cn } from '../utils/cn';

export interface PaginationProps {
  page: number;
  /** Rows per page; defaults to 20 (matches the app's list default). */
  size?: number;
  totalElements: number;
  totalPages: number;
  onPageChange: (p: number) => void;
  onSizeChange?: (s: number) => void;
  sizeOptions?: number[];
}

type PageItem = number | 'gap-start' | 'gap-end';

function buildPageItems(current: number, totalPages: number): PageItem[] {
  if (totalPages <= 7) {
    return Array.from({ length: totalPages }, (_, index) => index);
  }

  const visible = new Set<number>([0, totalPages - 1, current - 1, current, current + 1]);

  if (current <= 2) {
    visible.add(1);
    visible.add(2);
    visible.add(3);
  }
  if (current >= totalPages - 3) {
    visible.add(totalPages - 2);
    visible.add(totalPages - 3);
    visible.add(totalPages - 4);
  }

  const sorted = [...visible]
    .filter((value) => value >= 0 && value < totalPages)
    .sort((left, right) => left - right);

  const items: PageItem[] = [];
  sorted.forEach((value, index) => {
    const previous = sorted[index - 1];
    if (index > 0 && value - previous > 1) {
      items.push(previous === 0 ? 'gap-start' : 'gap-end');
    }
    items.push(value);
  });

  return items;
}

export function Pagination({
  page,
  size = 20,
  totalElements,
  totalPages,
  onPageChange,
  onSizeChange,
  sizeOptions = [10, 20, 50, 100],
}: PaginationProps) {
  const pages = Math.max(1, totalPages);
  const safePage = Math.min(Math.max(page, 0), pages - 1);
  const start = totalElements === 0 ? 0 : safePage * size + 1;
  const end = totalElements === 0 ? 0 : Math.min((safePage + 1) * size, totalElements);
  const items = buildPageItems(safePage, pages);
  const canPrevious = safePage > 0;
  const canNext = safePage < pages - 1;

  return (
    <nav
      aria-label="Pagination"
      className="flex flex-col gap-3 border-t border-slate-200 px-1 pt-3 sm:flex-row sm:items-center sm:justify-between"
    >
      <div className="flex items-center gap-3 text-sm text-slate-500">
        <span className="tabular-nums">
          {start}–{end} of {totalElements}
        </span>

        {onSizeChange ? (
          <label className="flex items-center gap-1.5 text-xs text-slate-500">
            <span className="sr-only">Rows per page</span>
            <select
              value={size}
              onChange={(event) => onSizeChange(Number(event.target.value))}
              aria-label="Rows per page"
              className="h-8 rounded-md border border-slate-200 bg-white px-2 pr-7 text-xs text-slate-700 shadow-sm outline-none transition-colors focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20"
            >
              {sizeOptions.map((option) => (
                <option key={option} value={option}>
                  {option} / page
                </option>
              ))}
            </select>
          </label>
        ) : null}
      </div>

      <div className="flex items-center gap-1">
        <button
          type="button"
          onClick={() => onPageChange(safePage - 1)}
          disabled={!canPrevious}
          aria-label="Previous page"
          className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-slate-200 bg-white text-slate-600 transition-colors hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40 disabled:cursor-not-allowed disabled:opacity-40"
        >
          <ChevronLeft className="h-4 w-4" aria-hidden="true" />
        </button>

        {items.map((item) =>
          typeof item === 'number' ? (
            <button
              key={item}
              type="button"
              onClick={() => onPageChange(item)}
              aria-label={`Page ${item + 1}`}
              aria-current={item === safePage ? 'page' : undefined}
              className={cn(
                'inline-flex h-8 min-w-[2rem] items-center justify-center rounded-md border px-2 text-xs font-medium tabular-nums transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40',
                item === safePage
                  ? 'border-blue-600 bg-blue-600 text-white'
                  : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50',
              )}
            >
              {item + 1}
            </button>
          ) : (
            <span
              key={item}
              className="inline-flex h-8 w-6 items-center justify-center text-xs text-slate-400"
              aria-hidden="true"
            >
              …
            </span>
          ),
        )}

        <button
          type="button"
          onClick={() => onPageChange(safePage + 1)}
          disabled={!canNext}
          aria-label="Next page"
          className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-slate-200 bg-white text-slate-600 transition-colors hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40 disabled:cursor-not-allowed disabled:opacity-40"
        >
          <ChevronRight className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>
    </nav>
  );
}

export default Pagination;
