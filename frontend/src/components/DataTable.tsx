import type { ReactNode } from 'react';
import { cn } from '../utils/cn';
import { EmptyState } from './EmptyState';
import { ErrorState } from './ErrorState';

export interface DataTableColumn<T> {
  key: string;
  header: ReactNode;
  render?: (row: T) => ReactNode;
  className?: string;
  width?: string;
}

export interface DataTableProps<T> {
  columns: DataTableColumn<T>[];
  data: T[];
  rowKey: (row: T) => string | number;
  loading?: boolean;
  error?: string | null;
  onRetry?: () => void;
  emptyMessage?: string;
  emptyDescription?: string;
  onRowClick?: (row: T) => void;
  actions?: (row: T) => ReactNode;
  dense?: boolean;
}

function defaultCell<T>(row: T, key: string): ReactNode {
  const value = (row as unknown as Record<string, unknown>)[key];
  if (value === null || value === undefined || value === '') {
    return <span className="text-slate-400">—</span>;
  }
  if (typeof value === 'boolean') {
    return value ? 'Yes' : 'No';
  }
  return String(value);
}

export function DataTable<T>({
  columns,
  data,
  rowKey,
  loading = false,
  error = null,
  onRetry,
  emptyMessage = 'No records found',
  emptyDescription = 'Try adjusting your search or filters.',
  onRowClick,
  actions,
  dense = false,
}: DataTableProps<T>) {
  const columnCount = columns.length + (actions ? 1 : 0);
  const cellPadding = dense ? 'px-3 py-2' : 'px-4 py-3';
  const skeletonRows = 6;
  const hasError = !loading && Boolean(error);
  const isEmpty = !loading && !hasError && data.length === 0;

  return (
    <div className="overflow-auto rounded-lg border border-slate-200 bg-white shadow-sm">
      <table className="min-w-full border-collapse text-left text-sm">
        <thead className="sticky top-0 z-10 bg-slate-50">
          <tr>
            {columns.map((column) => (
              <th
                key={column.key}
                scope="col"
                style={column.width ? { width: column.width } : undefined}
                className={cn(
                  'border-b border-slate-200 text-xs font-semibold uppercase tracking-wide text-slate-500',
                  cellPadding,
                  column.className,
                )}
              >
                {column.header}
              </th>
            ))}
            {actions ? (
              <th
                scope="col"
                className={cn(
                  'border-b border-slate-200 text-right text-xs font-semibold uppercase tracking-wide text-slate-500',
                  cellPadding,
                )}
              >
                Actions
              </th>
            ) : null}
          </tr>
        </thead>

        <tbody className="divide-y divide-slate-200">
          {loading
            ? Array.from({ length: skeletonRows }).map((_, rowIndex) => (
                <tr key={`skeleton-${rowIndex}`} aria-hidden="true">
                  {columns.map((column) => (
                    <td key={column.key} className={cellPadding}>
                      <div
                        className="skeleton h-4 motion-reduce:animate-none"
                        style={{ width: `${55 + ((rowIndex * 13 + column.key.length * 7) % 40)}%` }}
                      />
                    </td>
                  ))}
                  {actions ? (
                    <td className={cellPadding}>
                      <div className="skeleton ml-auto h-4 w-16 motion-reduce:animate-none" />
                    </td>
                  ) : null}
                </tr>
              ))
            : null}

          {hasError ? (
            <tr>
              <td colSpan={columnCount} className="p-0">
                <ErrorState message={error ?? 'Unable to load data.'} onRetry={onRetry} />
              </td>
            </tr>
          ) : null}

          {isEmpty ? (
            <tr>
              <td colSpan={columnCount} className="p-0">
                <EmptyState title={emptyMessage} description={emptyDescription} />
              </td>
            </tr>
          ) : null}

          {!loading && !hasError
            ? data.map((row) => {
                const key = rowKey(row);
                return (
                  <tr
                    key={key}
                    tabIndex={onRowClick ? 0 : undefined}
                    onClick={onRowClick ? () => onRowClick(row) : undefined}
                    onKeyDown={
                      onRowClick
                        ? (event) => {
                            if (event.key === 'Enter' || event.key === ' ') {
                              event.preventDefault();
                              onRowClick(row);
                            }
                          }
                        : undefined
                    }
                    className={cn(
                      'odd:bg-white even:bg-slate-50/70 transition-colors',
                      onRowClick
                        ? 'cursor-pointer hover:bg-slate-100/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-blue-500/40'
                        : 'hover:bg-slate-100/60',
                    )}
                  >
                    {columns.map((column) => (
                      <td
                        key={column.key}
                        className={cn('align-middle text-slate-700', cellPadding, column.className)}
                      >
                        {column.render ? column.render(row) : defaultCell(row, column.key)}
                      </td>
                    ))}
                    {actions ? (
                      <td className={cn('align-middle text-right', cellPadding)}>{actions(row)}</td>
                    ) : null}
                  </tr>
                );
              })
            : null}
        </tbody>
      </table>
    </div>
  );
}

export default DataTable;
