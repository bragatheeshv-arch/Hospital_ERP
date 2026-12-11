import { useEffect, useState } from 'react';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Bell,
  Check,
  CheckCheck,
  ChevronLeft,
  ChevronRight,
  Loader2,
  RefreshCw,
} from 'lucide-react';
import { API_V1, http } from '@/api/client';
import { EmptyState } from '@/components/EmptyState';
import { LoadingState } from '@/components/LoadingState';
import { PageHeader } from '@/components/PageHeader';
import { useToast } from '@/context/ToastContext';
import type { PageResponse } from '@/types/api';
import type { NotificationDto } from '@/types/domain';
import { cn } from '@/utils/cn';
import { extractErrorMessage } from '@/utils/errors';
import { formatDateTime, humanize } from '@/utils/format';

/**
 * Notification inbox. Reads the paginated inbox the backend scopes to the
 * principal — no recipient id travels from the client. Read state is a POST
 * per notification, or one bulk call for the whole inbox.
 */

const PAGE_SIZE = 20;

const TYPE_STYLES: Record<string, string> = {
  APPOINTMENT: 'bg-blue-50 text-blue-700 ring-blue-200',
  CONSULTATION: 'bg-indigo-50 text-indigo-700 ring-indigo-200',
  LABORATORY: 'bg-purple-50 text-purple-700 ring-purple-200',
  PHARMACY: 'bg-emerald-50 text-emerald-700 ring-emerald-200',
  INVENTORY: 'bg-amber-50 text-amber-700 ring-amber-200',
  BILLING: 'bg-rose-50 text-rose-700 ring-rose-200',
  PAYMENT: 'bg-teal-50 text-teal-700 ring-teal-200',
  HR: 'bg-cyan-50 text-cyan-700 ring-cyan-200',
  SYSTEM: 'bg-slate-100 text-slate-600 ring-slate-200',
  GENERAL: 'bg-slate-100 text-slate-600 ring-slate-200',
};

export default function NotificationsPage() {
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [page, setPage] = useState(0);
  const { success, error: toastError } = useToast();
  const queryClient = useQueryClient();

  const notificationsQuery = useQuery({
    queryKey: ['notifications', { page, size: PAGE_SIZE, unreadOnly }],
    queryFn: () =>
      http.get<PageResponse<NotificationDto>>(`${API_V1}/notifications`, {
        params: { page, size: PAGE_SIZE, unreadOnly },
      }),
    placeholderData: keepPreviousData,
  });

  const unreadCountQuery = useQuery({
    queryKey: ['notifications', 'unread-count'],
    queryFn: () => http.get<{ count: number }>(`${API_V1}/notifications/unread-count`),
  });

  const invalidateInbox = () => {
    void queryClient.invalidateQueries({ queryKey: ['notifications'] });
  };

  const markRead = useMutation({
    mutationFn: (id: number) =>
      http.post<NotificationDto>(`${API_V1}/notifications/${id}/read`),
    onSuccess: invalidateInbox,
    onError: (error) => toastError(extractErrorMessage(error, 'Could not mark the notification.')),
  });

  const markAllRead = useMutation({
    mutationFn: () => http.post<{ markedRead: number }>(`${API_V1}/notifications/read-all`),
    onSuccess: (result) => {
      success(
        result.markedRead > 0
          ? `${result.markedRead} notification${result.markedRead === 1 ? '' : 's'} marked as read.`
          : 'There were no unread notifications.',
      );
      invalidateInbox();
    },
    onError: (error) => toastError(extractErrorMessage(error, 'Could not mark the inbox as read.')),
  });

  const data = notificationsQuery.data;
  const items = data?.content ?? [];
  const totalElements = data?.totalElements ?? 0;
  const totalPages = data?.totalPages ?? 0;
  const unreadCount = unreadCountQuery.data?.count ?? 0;

  /* The inbox can shrink under the cursor (mark-all, filtering) — keep the
     page index inside the returned range. */
  useEffect(() => {
    if (!data) return;
    if (page > 0 && page >= data.totalPages) {
      setPage(Math.max(0, data.totalPages - 1));
    }
  }, [data, page]);

  const changeFilter = (nextUnreadOnly: boolean) => {
    setUnreadOnly(nextUnreadOnly);
    setPage(0);
  };

  const rangeStart = totalElements === 0 ? 0 : page * PAGE_SIZE + 1;
  const rangeEnd = page * PAGE_SIZE + items.length;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Notifications"
        description="Appointments, laboratory releases, stock alerts and finance events for your scope."
      />

      <section className="card overflow-hidden">
        <div className="flex flex-col gap-3 border-b border-slate-100 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div
            className="inline-flex w-fit rounded-lg border border-slate-200 bg-slate-50 p-0.5"
            role="group"
            aria-label="Filter notifications"
          >
            <button
              type="button"
              onClick={() => changeFilter(false)}
              aria-pressed={!unreadOnly}
              className={cn(
                'rounded-md px-3 py-1.5 text-xs font-medium transition-colors',
                !unreadOnly
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-500 hover:text-slate-700',
              )}
            >
              All
            </button>
            <button
              type="button"
              onClick={() => changeFilter(true)}
              aria-pressed={unreadOnly}
              className={cn(
                'inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors',
                unreadOnly
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-500 hover:text-slate-700',
              )}
            >
              Unread
              {unreadCount > 0 && (
                <span className="rounded-full bg-blue-600 px-1.5 py-0.5 text-[10px] font-semibold leading-none text-white">
                  {unreadCount > 99 ? '99+' : unreadCount}
                </span>
              )}
            </button>
          </div>

          <button
            type="button"
            onClick={() => markAllRead.mutate()}
            disabled={markAllRead.isPending || unreadCount === 0}
            className="btn-secondary btn-sm w-fit"
          >
            {markAllRead.isPending ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
            ) : (
              <CheckCheck className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            Mark all read
          </button>
        </div>

        {notificationsQuery.isPending ? (
          <div className="p-10">
            <LoadingState />
          </div>
        ) : notificationsQuery.isError ? (
          <div className="flex flex-col items-center gap-3 px-6 py-12 text-center">
            <span className="flex h-12 w-12 items-center justify-center rounded-full bg-red-50 text-red-500">
              <Bell className="h-6 w-6" aria-hidden="true" />
            </span>
            <div>
              <p className="text-sm font-medium text-slate-900">Could not load notifications</p>
              <p className="mt-1 max-w-sm text-xs text-slate-500">
                {extractErrorMessage(notificationsQuery.error)}
              </p>
            </div>
            <button
              type="button"
              onClick={() => void notificationsQuery.refetch()}
              className="btn-secondary btn-sm"
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              Try again
            </button>
          </div>
        ) : items.length === 0 ? (
          <div className="px-6 py-12">
            <EmptyState
              title={unreadOnly ? 'No unread notifications' : 'Inbox is empty'}
              description={
                unreadOnly
                  ? 'Everything in your scope has been read. Switch to All to review history.'
                  : 'Operational events for your branch and role will appear here.'
              }
            />
          </div>
        ) : (
          <ul className="divide-y divide-slate-100">
            {items.map((notification) => {
              const typeStyle = TYPE_STYLES[notification.type] ?? TYPE_STYLES.GENERAL;
              const pendingThis = markRead.isPending && markRead.variables === notification.id;

              return (
                <li
                  key={notification.id}
                  className={cn(
                    'flex gap-3 px-4 py-4 transition-colors sm:px-5',
                    notification.read ? 'bg-white' : 'bg-blue-50/30',
                  )}
                >
                  <span
                    className={cn(
                      'mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg',
                      notification.read ? 'bg-slate-100 text-slate-400' : 'bg-blue-100 text-blue-600',
                    )}
                  >
                    <Bell className="h-4 w-4" aria-hidden="true" />
                  </span>

                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                      <p
                        className={cn(
                          'text-sm',
                          notification.read
                            ? 'font-medium text-slate-700'
                            : 'font-semibold text-slate-900',
                        )}
                      >
                        {notification.title}
                      </p>
                      <span
                        className={cn(
                          'rounded-full px-2 py-0.5 text-[10px] font-medium uppercase tracking-wide ring-1 ring-inset',
                          typeStyle,
                        )}
                      >
                        {humanize(notification.type)}
                      </span>
                      {!notification.read && (
                        <span
                          className="h-1.5 w-1.5 rounded-full bg-blue-500"
                          aria-label="Unread"
                        />
                      )}
                    </div>

                    <p className="mt-1 text-sm leading-5 text-slate-500">{notification.message}</p>

                    <div className="mt-1.5 flex flex-wrap items-center gap-3 text-[11px] text-slate-400">
                      <span>{formatDateTime(notification.createdAt)}</span>
                    </div>
                  </div>

                  {!notification.read && (
                    <button
                      type="button"
                      onClick={() => markRead.mutate(notification.id)}
                      disabled={pendingThis}
                      className="self-start rounded-lg p-1.5 text-slate-400 transition-colors hover:bg-white hover:text-blue-600 disabled:opacity-50"
                      aria-label={`Mark "${notification.title}" as read`}
                      title="Mark as read"
                    >
                      {pendingThis ? (
                        <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                      ) : (
                        <Check className="h-4 w-4" aria-hidden="true" />
                      )}
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        )}

        {!notificationsQuery.isPending && items.length > 0 && (
          <div className="flex flex-col gap-2 border-t border-slate-100 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-xs text-slate-500">
              Showing {rangeStart}–{rangeEnd} of {totalElements}
            </p>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setPage((current) => Math.max(0, current - 1))}
                disabled={page <= 0}
                className="btn-secondary btn-sm"
              >
                <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
                Previous
              </button>
              <span className="text-xs text-slate-500">
                Page {page + 1} of {Math.max(totalPages, 1)}
              </span>
              <button
                type="button"
                onClick={() => setPage((current) => current + 1)}
                disabled={page + 1 >= totalPages}
                className="btn-secondary btn-sm"
              >
                Next
                <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
