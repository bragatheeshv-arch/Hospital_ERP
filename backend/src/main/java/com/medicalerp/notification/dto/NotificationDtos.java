package com.medicalerp.notification.dto;

import com.medicalerp.notification.entity.Notification;
import com.medicalerp.notification.entity.NotificationType;

import java.time.Instant;

/** Wire shapes for the notification inbox. Never expose the entity. */
public final class NotificationDtos {
    private NotificationDtos() {}

    public record NotificationDto(
            Long id,
            NotificationType type,
            String title,
            String message,
            String entityType,
            Long entityId,
            boolean read,
            Instant readAt,
            Instant createdAt
    ) {
        public static NotificationDto from(Notification notification) {
            return new NotificationDto(
                    notification.getId(),
                    notification.getType(),
                    notification.getTitle(),
                    notification.getMessage(),
                    notification.getEntityType(),
                    notification.getEntityId(),
                    notification.getReadAt() != null,
                    notification.getReadAt(),
                    notification.getCreatedAt()
            );
        }
    }

    public record UnreadCountDto(long count) {}

    public record ReadAllResult(int markedRead) {}
}
