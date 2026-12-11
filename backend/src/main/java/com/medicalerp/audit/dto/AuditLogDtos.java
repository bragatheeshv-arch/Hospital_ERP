package com.medicalerp.audit.dto;

import java.time.Instant;

/** Read-only projection of an audit row. */
public final class AuditLogDtos {
    private AuditLogDtos() {}

    public record AuditLogDto(
            Long id,
            Long organizationId,
            Long branchId,
            Long userId,
            String userEmail,
            String action,
            String entityType,
            String entityId,
            String details,
            String correlationId,
            String ipAddress,
            Instant createdAt
    ) {}
}
