import { useCallback, useMemo, useState } from 'react';

export interface UsePaginationOptions {
  /** Zero-based index, matching `PageResponse.page`. */
  initialPage?: number;
  initialSize?: number;
  /** Latest `totalElements` from the API response. */
  totalElements?: number;
}

export interface PaginationQuery {
  page: number;
  size: number;
}

/**
 * Pagination state for API-backed tables. Pages in the Spring `PageResponse`
 * are zero-based; this hook keeps that convention end to end so the value can
 * be passed straight into query params.
 */
export function usePagination({
  initialPage = 0,
  initialSize = 20,
  totalElements = 0,
}: UsePaginationOptions = {}) {
  const [page, setPageState] = useState(initialPage);
  const [size, setSizeState] = useState(initialSize);

  const totalPages = Math.max(1, Math.ceil(totalElements / Math.max(1, size)));
  const lastPage = totalPages - 1;

  const setPage = useCallback(
    (next: number) => {
      setPageState((current) => {
        const target = Math.trunc(next);
        if (!Number.isFinite(target)) return current;
        return Math.min(Math.max(target, 0), Math.max(0, Math.ceil(totalElements / Math.max(1, size)) - 1));
      });
    },
    [size, totalElements],
  );

  const setSize = useCallback((next: number) => {
    setSizeState(Math.max(1, Math.trunc(next) || 1));
    setPageState(0);
  }, []);

  const next = useCallback(() => setPage(page + 1), [page, setPage]);
  const previous = useCallback(() => setPage(page - 1), [page, setPage]);
  const first = useCallback(() => setPage(0), [setPage]);
  const last = useCallback(() => setPage(lastPage), [lastPage, setPage]);
  const reset = useCallback(() => setPageState(initialPage), [initialPage]);

  const queryParams = useMemo<PaginationQuery>(() => ({ page, size }), [page, size]);

  return {
    page,
    size,
    totalPages,
    totalElements,
    queryParams,
    canPrevious: page > 0,
    canNext: page < lastPage,
    setPage,
    setSize,
    next,
    previous,
    first,
    last,
    reset,
  };
}
