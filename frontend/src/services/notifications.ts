import { API_V1, get, post } from '@/api/client';
import type {
  NotificationDto,
  NotificationListParams,
  PageResponse,
  ReadAllResultDto,
  UnreadCountDto,
} from '@/types/domain';

const NOTIFICATIONS = `${API_V1}/notifications`;

/** `/api/v1/notifications` — the in-app inbox. */
export function listNotifications(
  params: NotificationListParams = {},
): Promise<PageResponse<NotificationDto>> {
  return get<PageResponse<NotificationDto>>(NOTIFICATIONS, { params });
}

export function unreadCount(): Promise<UnreadCountDto> {
  return get<UnreadCountDto>(`${NOTIFICATIONS}/unread-count`);
}

export function markRead(id: number): Promise<NotificationDto> {
  return post<NotificationDto>(`${NOTIFICATIONS}/${id}/read`);
}

/** Returns `{ markedRead }`, not void. */
export function markAllRead(): Promise<ReadAllResultDto> {
  return post<ReadAllResultDto>(`${NOTIFICATIONS}/read-all`);
}

export const notificationsApi = {
  listNotifications,
  unreadCount,
  markRead,
  markAllRead,
};
