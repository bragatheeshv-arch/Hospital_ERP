import { useEffect, useState } from 'react';

/**
 * Delays propagating a fast-changing value (search boxes, filter inputs).
 * The timer resets on every change, so only the settled value reaches the
 * expensive consumer (queries, network calls).
 */
export function useDebounce<T>(value: T, delay = 300): T {
  const [debounced, setDebounced] = useState(value);

  useEffect(() => {
    const timer = window.setTimeout(() => setDebounced(value), delay);
    return () => window.clearTimeout(timer);
  }, [value, delay]);

  return debounced;
}
