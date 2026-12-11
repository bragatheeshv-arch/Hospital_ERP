import { useId, useState, type ReactNode } from 'react';
import { ChevronDown, RotateCcw } from 'lucide-react';
import { cn } from '../utils/cn';

export interface FilterPanelProps {
  children: ReactNode;
  onReset?: () => void;
  title?: string;
  collapsible?: boolean;
}

export function FilterPanel({
  children,
  onReset,
  title = 'Filters',
  collapsible = false,
}: FilterPanelProps) {
  const [open, setOpen] = useState(true);
  const contentId = useId();
  const expanded = !collapsible || open;

  return (
    <section className="rounded-lg border border-slate-200 bg-white shadow-sm" aria-label={title}>
      <div className="flex items-center justify-between gap-3 px-4 py-3">
        <div className="flex items-center gap-2">
          {collapsible ? (
            <button
              type="button"
              onClick={() => setOpen((current) => !current)}
              aria-expanded={expanded}
              aria-controls={contentId}
              className="inline-flex items-center gap-2 rounded-md text-sm font-medium text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40"
            >
              {title}
              <ChevronDown
                aria-hidden="true"
                className={cn(
                  'h-4 w-4 text-slate-400 transition-transform motion-reduce:transition-none',
                  expanded ? 'rotate-180' : 'rotate-0',
                )}
              />
            </button>
          ) : (
            <h2 className="text-sm font-medium text-slate-900">{title}</h2>
          )}
        </div>

        {onReset ? (
          <button
            type="button"
            onClick={onReset}
            className="inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-xs font-medium text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40"
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            Reset
          </button>
        ) : null}
      </div>

      <div
        id={contentId}
        hidden={!expanded}
        className="border-t border-slate-200 px-4 py-4"
      >
        {children}
      </div>
    </section>
  );
}

export default FilterPanel;
