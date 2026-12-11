package com.medicalerp.notification.controller;

import com.medicalerp.common.response.ApiResponse;
import com.medicalerp.common.response.PageResponse;
import com.medicalerp.notification.dto.NotificationDtos;
import com.medicalerp.notification.service.NotificationService;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Sort;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/**
 * Inbox endpoints. Every query is scoped to the authenticated principal inside
 * NotificationService; no endpoint accepts a recipient id, so one user can never
 * read another user's notifications.
 */
@RestController
@RequestMapping("/api/v1/notifications")
public class NotificationController {

    private static final int MAX_PAGE_SIZE = 100;

    private final NotificationService notificationService;

    public NotificationController(NotificationService notificationService) {
        this.notificationService = notificationService;
    }

    @GetMapping
    @PreAuthorize("hasAuthority(T(com.medicalerp.role.entity.Permissions).NOTIFICATION_READ)")
    public ApiResponse<PageResponse<NotificationDtos.NotificationDto>> list(
            @RequestParam(defaultValue = "false") boolean unreadOnly,
            @RequestParam(defaultValue = "0") int page,
            @RequestParam(defaultValue = "20") int size) {

        PageRequest pageable = PageRequest.of(
                Math.max(page, 0),
                Math.min(Math.max(size, 1), MAX_PAGE_SIZE),
                Sort.by(Sort.Direction.DESC, "createdAt"));
        return ApiResponse.ok(notificationService.list(unreadOnly, pageable));
    }

    @GetMapping("/unread-count")
    @PreAuthorize("hasAuthority(T(com.medicalerp.role.entity.Permissions).NOTIFICATION_READ)")
    public ApiResponse<NotificationDtos.UnreadCountDto> unreadCount() {
        return ApiResponse.ok(new NotificationDtos.UnreadCountDto(notificationService.unreadCount()));
    }

    @PostMapping("/{id}/read")
    @PreAuthorize("hasAuthority(T(com.medicalerp.role.entity.Permissions).NOTIFICATION_READ)")
    public ApiResponse<NotificationDtos.NotificationDto> markRead(@PathVariable Long id) {
        return ApiResponse.ok(notificationService.markRead(id));
    }

    @PostMapping("/read-all")
    @PreAuthorize("hasAuthority(T(com.medicalerp.role.entity.Permissions).NOTIFICATION_READ)")
    public ApiResponse<NotificationDtos.ReadAllResult> markAllRead() {
        return ApiResponse.ok(notificationService.markAllRead());
    }
}
