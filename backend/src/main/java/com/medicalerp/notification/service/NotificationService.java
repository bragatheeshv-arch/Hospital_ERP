package com.medicalerp.notification.service;

import com.medicalerp.common.exception.ApiException;
import com.medicalerp.common.response.PageResponse;
import com.medicalerp.notification.dto.NotificationDtos;
import com.medicalerp.notification.entity.Notification;
import com.medicalerp.notification.entity.NotificationType;
import com.medicalerp.notification.repository.NotificationRepository;
import com.medicalerp.security.SecurityUtils;
import com.medicalerp.user.entity.User;
import com.medicalerp.user.repository.UserRepository;
import jakarta.persistence.criteria.Predicate;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.domain.Specification;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;
import java.util.ArrayList;
import java.util.List;

/**
 * Notification fan-out and per-user inbox.
 *
 * The notify* methods use REQUIRED transaction semantics on purpose: when they
 * are called from inside a business transaction they join it, so a notification
 * can never commit for an operation that later rolls back. When called with no
 * surrounding transaction they create their own.
 */
@Service
public class NotificationService {

    private static final Logger log = LoggerFactory.getLogger(NotificationService.class);

    private final NotificationRepository notificationRepository;
    private final UserRepository userRepository;

    public NotificationService(NotificationRepository notificationRepository,
                               UserRepository userRepository) {
        this.notificationRepository = notificationRepository;
        this.userRepository = userRepository;
    }

    /**
     * Creates one notification for one recipient.
     *
     * Notification delivery is a side effect of a business action, so this method
     * is deliberately forgiving: a missing recipient, a missing organization or
     * blank text is logged and skipped instead of aborting the caller's work.
     */
    @Transactional
    public void notifyUser(Long userId, Long orgId, Long branchId, NotificationType type,
                           String title, String message, String entityType, Long entityId) {
        if (userId == null || type == null) {
            log.warn("Skipping notification: userId and type are required (userId={}, type={})", userId, type);
            return;
        }
        User recipient = userRepository.findById(userId).orElse(null);
        if (recipient == null) {
            log.warn("Skipping notification {}: recipient user {} does not exist", type, userId);
            return;
        }
        Long organizationId = orgId != null ? orgId : recipient.getOrganization().getId();
        if (organizationId == null) {
            log.warn("Skipping notification {} for user {}: no organization resolved", type, userId);
            return;
        }

        Notification notification = new Notification();
        notification.setOrganizationId(organizationId);
        notification.setBranchId(branchId);
        notification.setRecipientUserId(userId);
        notification.setType(type);
        notification.setTitle(truncate(title == null || title.isBlank() ? type.name() : title, 200));
        notification.setMessage(truncate(message == null ? "" : message, 1000));
        notification.setEntityType(truncate(entityType, 60));
        notification.setEntityId(entityId);
        notificationRepository.save(notification);
    }

    /**
     * Fans a notification out to every user holding {@code roleCode}.
     *
     * A non-null branchId limits recipients to that branch (active assignment or
     * home branch); a null branchId targets the whole organization. No matching
     * user is a normal outcome, not an error.
     */
    @Transactional
    public void notifyBranchRole(Long orgId, Long branchId, String roleCode, NotificationType type,
                                 String title, String message, String entityType, Long entityId) {
        if (orgId == null || roleCode == null || roleCode.isBlank() || type == null) {
            log.warn("Skipping role notification: orgId, roleCode and type are required (orgId={}, roleCode={}, type={})",
                    orgId, roleCode, type);
            return;
        }

        List<Long> recipientIds = branchId == null
                ? notificationRepository.findUserIdsByRoleInOrganization(orgId, roleCode)
                : notificationRepository.findUserIdsByRoleInBranch(orgId, branchId, roleCode);

        if (recipientIds.isEmpty()) {
            log.debug("No recipients for role {} in org {} branch {}", roleCode, orgId, branchId);
            return;
        }
        for (Long recipientId : recipientIds) {
            notifyUser(recipientId, orgId, branchId, type, title, message, entityType, entityId);
        }
    }

    /** Current user's inbox. The recipient filter is applied from the principal, never from a request parameter. */
    @Transactional(readOnly = true)
    public PageResponse<NotificationDtos.NotificationDto> list(boolean unreadOnly, Pageable pageable) {
        Long userId = SecurityUtils.currentUserId();

        Specification<Notification> specification = (root, query, criteriaBuilder) -> {
            List<Predicate> predicates = new ArrayList<>();
            predicates.add(criteriaBuilder.equal(root.get("recipientUserId"), userId));
            if (unreadOnly) {
                predicates.add(criteriaBuilder.isNull(root.get("readAt")));
            }
            return criteriaBuilder.and(predicates.toArray(Predicate[]::new));
        };

        Page<Notification> page = notificationRepository.findAll(specification, pageable);
        return PageResponse.from(page, NotificationDtos.NotificationDto::from);
    }

    @Transactional(readOnly = true)
    public long unreadCount() {
        return notificationRepository.countByRecipientUserIdAndReadAtIsNull(SecurityUtils.currentUserId());
    }

    @Transactional
    public NotificationDtos.NotificationDto markRead(Long notificationId) {
        Long userId = SecurityUtils.currentUserId();
        Notification notification = notificationRepository.findByIdAndRecipientUserId(notificationId, userId)
                .orElseThrow(() -> ApiException.notFound("Notification"));
        if (notification.getReadAt() == null) {
            notification.setReadAt(Instant.now());
        }
        return NotificationDtos.NotificationDto.from(notification);
    }

    @Transactional
    public NotificationDtos.ReadAllResult markAllRead() {
        Long userId = SecurityUtils.currentUserId();
        List<Notification> unread = notificationRepository.findAllByRecipientUserIdAndReadAtIsNull(userId);
        Instant now = Instant.now();
        unread.forEach(notification -> notification.setReadAt(now));
        notificationRepository.saveAll(unread);
        return new NotificationDtos.ReadAllResult(unread.size());
    }

    private static String truncate(String value, int max) {
        if (value == null) return null;
        return value.length() <= max ? value : value.substring(0, max);
    }
}
