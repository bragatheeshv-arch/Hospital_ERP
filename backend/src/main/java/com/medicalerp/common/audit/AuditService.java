package com.medicalerp.common.audit;

import jakarta.persistence.EntityManager;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

/**
 * Single write path for audit records. Uses REQUIRES_NEW so an audit row
 * survives even when the surrounding business transaction rolls back.
 */
@Service
public class AuditService {
    private static final Logger log = LoggerFactory.getLogger(AuditService.class);
    private final EntityManager entityManager;

    public AuditService(EntityManager entityManager) {
        this.entityManager = entityManager;
    }

    @Transactional(propagation = Propagation.REQUIRES_NEW)
    public void record(AuditEntry entry) {
        try {
            AuditLog row = new AuditLog();
            row.setOrganizationId(entry.organizationId());
            row.setBranchId(entry.branchId());
            row.setUserId(entry.userId());
            row.setUserEmail(entry.userEmail());
            row.setAction(entry.action());
            row.setEntityType(entry.entityType());
            row.setEntityId(entry.entityId());
            row.setDetails(truncate(entry.details()));
            row.setCorrelationId(entry.correlationId());
            row.setIpAddress(entry.ipAddress());
            entityManager.persist(row);
        } catch (RuntimeException ex) {
            // Audit failure must not break the business action, but must be visible in ops logs.
            log.error("Failed to persist audit entry action={} entity={}", entry.action(), entry.entityType(), ex);
        }
    }

    private String truncate(String value) {
        if (value == null) return null;
        return value.length() <= 2000 ? value : value.substring(0, 2000);
    }

    public record AuditEntry(
            Long organizationId,
            Long branchId,
            Long userId,
            String userEmail,
            String action,
            String entityType,
            String entityId,
            String details,
            String correlationId,
            String ipAddress
    ) {}
}
