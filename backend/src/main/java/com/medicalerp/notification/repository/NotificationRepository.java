package com.medicalerp.notification.repository;

import com.medicalerp.notification.entity.Notification;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.JpaSpecificationExecutor;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.util.List;
import java.util.Optional;

public interface NotificationRepository extends JpaRepository<Notification, Long>, JpaSpecificationExecutor<Notification> {

    long countByRecipientUserIdAndReadAtIsNull(Long recipientUserId);

    Optional<Notification> findByIdAndRecipientUserId(Long id, Long recipientUserId);

    List<Notification> findAllByRecipientUserIdAndReadAtIsNull(Long recipientUserId);

    /**
     * Recipients for a role inside one branch. A user qualifies through an active
     * branch assignment or through the home branch, so home-branch staff receive
     * operational notifications without an extra assignment row.
     * Native query: branch membership lives in user_branch_assignments and does
     * not exist as an association on the User entity.
     */
    @Query(value = """
            SELECT DISTINCT u.id
            FROM users u
            JOIN user_roles ur ON ur.user_id = u.id
            JOIN roles r ON r.id = ur.role_id
            LEFT JOIN user_branch_assignments uba
                   ON uba.user_id = u.id AND uba.branch_id = :branchId AND uba.active = 1
            WHERE r.code = :roleCode
              AND u.organization_id = :orgId
              AND u.enabled = 1
              AND (uba.id IS NOT NULL OR u.home_branch_id = :branchId)
            """, nativeQuery = true)
    List<Long> findUserIdsByRoleInBranch(@Param("orgId") Long orgId,
                                         @Param("branchId") Long branchId,
                                         @Param("roleCode") String roleCode);

    /** Organization-wide recipients for a role, used when branchId is null. */
    @Query(value = """
            SELECT DISTINCT u.id
            FROM users u
            JOIN user_roles ur ON ur.user_id = u.id
            JOIN roles r ON r.id = ur.role_id
            WHERE r.code = :roleCode
              AND u.organization_id = :orgId
              AND u.enabled = 1
            """, nativeQuery = true)
    List<Long> findUserIdsByRoleInOrganization(@Param("orgId") Long orgId,
                                               @Param("roleCode") String roleCode);
}
