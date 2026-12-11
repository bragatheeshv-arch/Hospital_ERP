import { Suspense, useCallback, useState } from 'react';
import { Outlet } from 'react-router-dom';
import { LoadingState } from '@/components/LoadingState';
import { cn } from '@/utils/cn';
import { Navbar } from './Navbar';
import { Sidebar } from './Sidebar';

/**
 * Authenticated shell.
 *
 * Sidebar: 260px on desktop, 72px icon rail when collapsed, off-canvas drawer
 * under `lg`. The content column is offset with padding (not margin) so the
 * sticky navbar keeps the full viewport width and never jumps on collapse.
 */

const COLLAPSE_KEY = 'merp.sidebarCollapsed';

function readCollapsed(): boolean {
  try {
    return window.localStorage.getItem(COLLAPSE_KEY) === '1';
  } catch {
    return false;
  }
}

export function AppLayout() {
  const [mobileOpen, setMobileOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(readCollapsed);

  const toggleCollapsed = useCallback(() => {
    setCollapsed((current) => {
      const next = !current;
      try {
        window.localStorage.setItem(COLLAPSE_KEY, next ? '1' : '0');
      } catch {
        // Preference only; ignore unavailable storage.
      }
      return next;
    });
  }, []);

  return (
    <div className="min-h-screen bg-slate-50">
      <Sidebar
        collapsed={collapsed}
        onToggleCollapsed={toggleCollapsed}
        mobileOpen={mobileOpen}
        onCloseMobile={() => setMobileOpen(false)}
      />

      <div
        className={cn(
          'flex min-h-screen flex-col transition-[padding] duration-200',
          collapsed ? 'lg:pl-[72px]' : 'lg:pl-[260px]',
        )}
      >
        <Navbar onOpenSidebar={() => setMobileOpen(true)} />

        <main className="flex-1 px-4 pb-12 pt-6 sm:px-6 lg:px-8">
          <div className="mx-auto w-full max-w-[1400px]">
            <Suspense fallback={<LoadingState />}>
              <Outlet />
            </Suspense>
          </div>
        </main>
      </div>
    </div>
  );
}
