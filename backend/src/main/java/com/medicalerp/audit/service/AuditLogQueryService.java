package com.medicalerp.audit.service;

import com.medicalerp.audit.dto.AuditLogDtos.AuditLogDto;
import com.medicalerp.audit.repository.AuditLogRepository;
import com.medicalerp.common.audit.AuditLog;
import com.medicalerp.common.response.PageResponse;
import com.medicalerp.role.entity.RoleCodes;
import com.medicalerp.security.SecurityUtils;
import com.medicalerp.security.UserPrincipal;
import jakarta.persistence.criteria.Predicate;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Sort;
import org.springframework.data.jpa.domain.Specification;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;
import java.util.Locale;
import java.util.Set;

/**
 * Read-only audit query. Scope is enforced in SQL: a non-super-admin only sees
 * rows for their own organization and for branches they can access (plus
 * organization-level rows that carry no branch).
 */
@Service
public class AuditLogQueryService {

    private static final int MAX_PAGE_SIZE = 100;

    private final AuditLogRepository auditLogRepository;

    public AuditLogQueryService(AuditLogRepository auditLogRepository) {
        this.auditLogRepository = auditLogRepository;
    }

    @Transactional(readOnly = true)
    public PageResponse<AuditLogDto> search(String search, String action, Long branchId,
                                            Instant from, Instant to, int page, int size) {
        UserPrincipal principal = SecurityUtils.currentPrincipal();
        if (branchId != null) {
            SecurityUtils.assertBranchAccess(branchId);
        }

        Specification<AuditLog> spec = (root, query, cb) -> cb.conjunction();

        if (!principal.hasRole(RoleCodes.SUPER_ADMIN)) {
            spec = spec.and((root, query, cb) ->
                    cb.equal(root.get("organizationId"), principal.getOrganizationId()));

            Set<Long> branchIds = principal.getBranchIds();
            spec = spec.and((root, query, cb) -> {
                Predicate ownBranches = branchIds.isEmpty()
                        ? cb.disjunction()
                        : root.get("branchId").in(branchIds);
                return cb.or(ownBranches, cb.isNull(root.get("branchId")));
            });
        }
        if (branchId != null) {
            spec = spec.and((root, query, cb) -> cb.equal(root.get("branchId"), branchId));
        }
        if (action != null && !action.isBlank()) {
            String normalizedAction = action.trim().toUpperCase(Locale.ROOT);
            spec = spec.and((root, query, cb) -> cb.equal(root.get("action"), normalizedAction));
        }
        if (search != null && !search.isBlank()) {
            String like = "%" + search.trim().toLowerCase(Locale.ROOT) + "%";
            spec = spec.and((root, query, cb) -> cb.or(
                    cb.like(cb.lower(root.get("userEmail")), like),
                    cb.like(cb.lower(root.get("entityId")), like),
                    cb.like(cb.lower(root.get("details")), like)
            ));
        }
        if (from != null) {
            spec = spec.and((root, query, cb) ->
                    cb.greaterThanOrEqualTo(root.<Instant>get("createdAt"), from));
        }
        if (to != null) {
            spec = spec.and((root, query, cb) ->
                    cb.lessThanOrEqualTo(root.<Instant>get("createdAt"), to));
        }

        Page<AuditLog> result = auditLogRepository.findAll(spec,
                PageRequest.of(Math.max(page, 0), normalizeSize(size),
                        Sort.by(Sort.Direction.DESC, "createdAt")));
        return PageResponse.from(result, this::toDto);
    }

    private AuditLogDto toDto(AuditLog log) {
        return new AuditLogDto(
                log.getId(),
                log.getOrganizationId(),
                log.getBranchId(),
                log.getUserId(),
                log.getUserEmail(),
                log.getAction(),
                log.getEntityType(),
                log.getEntityId(),
                log.getDetails(),
                log.getCorrelationId(),
                log.getIpAddress(),
                log.getCreatedAt()
        );
    }

    private static int normalizeSize(int size) {
        if (size <= 0) return 20;
        return Math.min(size, MAX_PAGE_SIZE);
    }
}
