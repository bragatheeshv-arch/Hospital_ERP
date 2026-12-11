import { useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { Bell, CheckCheck, Loader2 } from 'lucide-react';
import { API_V1, http } from '../api/client';
import type { PageResponse } from '../types/api';
import type { NotificationDto } from '../types/domain';
import { cn } from '../utils/cn';
import { formatDateTime } from '../utils/format';

type UnreadCountPayload =
  | number
  | {
      count?: number;
      unreadCount?: number;
      total?: number;
      totalElements?: number;
    }
  | null;

type NotificationListPayload =
  | NotificationDto[]
  | PageResponse<NotificationDto>
  | { content?: NotificationDto[] }
  | null;

function normalizeUnreadCount(payload: UnreadCountPayload | undefined): number {
  if (typeof payload === 'number') {
    return Number.isFinite(payload) ? payload : 0;
  }
  if (!payload) return 0;
  const candidate = payload.unreadCount ?? payload.count ?? payload.totalElements ?? payload.total ?? 0;
  return Number.isFinite(candidate) ? Math.max(0, candidate) : 0;
}

function normalizeNotifications(payload: NotificationListPayload | undefined): NotificationDto[] {
  if (!payload) return [];
  if (Array.isArray(payload)) return payload;
  return Array.isArray(payload.content) ? payload.content : [];
}

const NOTIFICATIONS_KEY = ['notifications'] as const;

export function NotificationPanel() {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const queryClient = useQueryClient();

  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: NOTIFICATIONS_KEY });
  };

  const unreadQuery = useQuery({
    queryKey: [...NOTIFICATIONS_KEY, 'unread-count'],
    queryFn: () => http.get<UnreadCountPayload>(`${API_V1}/notifications/unread-count`),
    staleTime: 30_000,
    refetchInterval: 60_000,
  });

  const listQuery = useQuery({
    queryKey: [...NOTIFICATIONS_KEY, 'unread-preview'],
    queryFn: () =>
      http.get<NotificationListPayload>(`${API_V1}/notifications`, {
        params: { unreadOnly: true, size: 8 },
      }),
    enabled: open,
    staleTime: 15_000,
  });

  const markRead = useMutation({
    mutationFn: (id: number) => http.post<void>(`${API_V1}/notifications/${id}/read`),
    onSuccess: invalidate,
  });

  const markAll = useMutation({
    mutationFn: () => http.post<void>(`${API_V1}/notifications/read-all`),
    onSuccess: invalidate,
  });

  useEffect(() => {
    if (!open) return;

    const handlePointerDown = (event: MouseEvent) => {
      const container = containerRef.current;
      if (!container || !(event.target instanceof Node)) return;
      if (!container.contains(event.target)) setOpen(false);
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };

    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);

    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  const unreadCount = normalizeUnreadCount(unreadQuery.data);
  const notifications = normalizeNotifications(listQuery.data);
  const badgeLabel = unreadCount > 99 ? '99+' : String(unreadCount);

  const handleOpenNotification = (notification: NotificationDto) => {
    if (!notification.read) markRead.mutate(notification.id);
    setOpen(false);
    // Backend NotificationDto carries no deep link; opening only marks read.
  };

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((current) => !current)}
        aria-label={unreadCount > 0 ? `Notifications, ${unreadCount} unread` : 'Notifications'}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls="notification-panel"
        className="relative inline-flex h-9 w-9 items-center justify-center rounded-lg text-slate-600 transition-colors hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40"
      >
        <Bell className="h-5 w-5" aria-hidden="true" />
        {unreadCount > 0 ? (
          <span
            className="absolute -right-0.5 -top-0.5 inline-flex min-w-[1.15rem] items-center justify-center rounded-full bg-red-600 px-1 text-[10px] font-semibold leading-4 text-white"
            aria-hidden="true"
          >
            {badgeLabel}
          </span>
        ) : null}
      </button>

      {open ? (
        <div
          id="notification-panel"
          role="dialog"
          aria-label="Notifications"
          className="absolute right-0 z-50 mt-2 w-[22rem] overflow-hidden rounded-lg border border-slate-200 bg-white shadow-lg sm:w-96"
        >
          <div className="flex items-center justify-between gap-2 border-b border-slate-200 px-4 py-3">
            <h3 className="text-sm font-semibold text-slate-900">Notifications</h3>
            <button
              type="button"
              onClick={() => markAll.mutate()}
              disabled={unreadCount === 0 || markAll.isPending}
              className="inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-xs font-medium text-blue-600 transition-colors hover:bg-blue-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40 disabled:cursor-not-allowed disabled:text-slate-400 disabled:hover:bg-transparent"
            >
              {markAll.isPending ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin motion-reduce:animate-none" aria-hidden="true" />
              ) : (
                <CheckCheck className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              Mark all read
            </button>
          </div>

          <div className="max-h-[24rem] overflow-y-auto">
            {listQuery.isLoading ? (
              <div className="space-y-3 px-4 py-4" aria-hidden="true">
                {Array.from({ length: 3 }).map((_, index) => (
                  <div key={index} className="space-y-1.5">
                    <div className="skeleton h-3.5 w-3/4 motion-reduce:animate-none" />
                    <div className="skeleton h-3 w-full motion-reduce:animate-none" />
                  </div>
                ))}
              </div>
            ) : listQuery.isError ? (
              <div className="px-4 py-6 text-center text-sm text-slate-500">
                <p>Could not load notifications.</p>
                <button
                  type="button"
                  onClick={() => void listQuery.refetch()}
                  className="mt-2 text-xs font-medium text-blue-600 hover:text-blue-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40"
                >
                  Try again
                </button>
              </div>
            ) : notifications.length === 0 ? (
              <div className="px-4 py-8 text-center">
                <Bell className="mx-auto h-6 w-6 text-slate-300" aria-hidden="true" />
                <p className="mt-2 text-sm text-slate-500">You’re all caught up.</p>
              </div>
            ) : (
              <ul className="divide-y divide-slate-200">
                {notifications.map((notification) => (
                  <li key={notification.id}>
                    <button
                      type="button"
                      onClick={() => handleOpenNotification(notification)}
                      className={cn(
                        'flex w-full items-start gap-2.5 px-4 py-3 text-left transition-colors hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-blue-500/40',
                        !notification.read && 'bg-blue-50/40',
                      )}
                    >
                      <span
                        className={cn(
                          'mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full',
                          notification.read ? 'bg-transparent' : 'bg-blue-600',
                        )}
                        aria-hidden="true"
                      />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium text-slate-900">
                          {notification.title}
                        </span>
                        <span className="mt-0.5 line-clamp-2 block text-xs leading-relaxed text-slate-500">
                          {notification.message}
                        </span>
                        <span className="mt-1 block text-[11px] text-slate-400">
                          {formatDateTime(notification.createdAt)}
                        </span>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="border-t border-slate-200 px-4 py-2.5 text-center">
            <Link
              to="/branch/notifications"
              onClick={() => setOpen(false)}
              className="text-xs font-medium text-blue-600 transition-colors hover:text-blue-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40"
            >
              View all
            </Link>
          </div>
        </div>
      ) : null}
    </div>
  );
}

export default NotificationPanel;
