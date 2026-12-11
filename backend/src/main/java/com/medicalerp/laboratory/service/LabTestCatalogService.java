package com.medicalerp.laboratory.service;

import com.medicalerp.branch.entity.Branch;
import com.medicalerp.branch.repository.BranchRepository;
import com.medicalerp.common.audit.AuditService;
import com.medicalerp.common.correlation.CorrelationIdFilter;
import com.medicalerp.common.exception.ApiException;
import com.medicalerp.common.response.PageResponse;
import com.medicalerp.laboratory.dto.LabDtos;
import com.medicalerp.laboratory.entity.LabTest;
import com.medicalerp.laboratory.repository.LabTestRepository;
import com.medicalerp.organization.entity.Organization;
import com.medicalerp.organization.repository.OrganizationRepository;
import com.medicalerp.security.SecurityUtils;
import com.medicalerp.security.UserPrincipal;
import jakarta.persistence.criteria.Join;
import jakarta.persistence.criteria.JoinType;
import jakarta.persistence.criteria.Predicate;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Sort;
import org.springframework.data.jpa.domain.Specification;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

/** Catalog maintenance and branch-aware catalog search. */
@Service
public class LabTestCatalogService {

    private static final int MAX_PAGE_SIZE = 100;

    private final LabTestRepository labTestRepository;
    private final OrganizationRepository organizationRepository;
    private final BranchRepository branchRepository;
    private final AuditService auditService;

    public LabTestCatalogService(LabTestRepository labTestRepository,
                                 OrganizationRepository organizationRepository,
                                 BranchRepository branchRepository,
                                 AuditService auditService) {
        this.labTestRepository = labTestRepository;
        this.organizationRepository = organizationRepository;
        this.branchRepository = branchRepository;
        this.auditService = auditService;
    }

    @Transactional(readOnly = true)
    public PageResponse<LabDtos.LabTestDto> list(Long branchId, String category, Boolean active,
                                                 String search, int page, int size) {
        Long organizationId = SecurityUtils.currentOrgId();
        if (branchId != null) {
            SecurityUtils.assertBranchAccess(branchId);
        }

        Specification<LabTest> specification = (root, query, cb) -> {
            List<Predicate> predicates = new ArrayList<>();
            predicates.add(cb.equal(root.get("organization").get("id"), organizationId));

            if (branchId != null) {
                // Explicit left join keeps organization-wide entries (branch_id IS NULL).
                Join<LabTest, Branch> testBranch = root.join("branch", JoinType.LEFT);
                predicates.add(cb.or(
                        cb.isNull(testBranch.get("id")),
                        cb.equal(testBranch.get("id"), branchId)));
            }
            if (category != null && !category.isBlank()) {
                predicates.add(cb.equal(cb.lower(root.get("category")),
                        category.trim().toLowerCase(Locale.ROOT)));
            }
            if (active != null) {
                predicates.add(cb.equal(root.get("active"), active));
            }
            if (search != null && !search.isBlank()) {
                String pattern = "%" + search.trim().toLowerCase(Locale.ROOT) + "%";
                predicates.add(cb.or(
                        cb.like(cb.lower(root.get("code")), pattern),
                        cb.like(cb.lower(root.get("name")), pattern)));
            }
            return cb.and(predicates.toArray(new Predicate[0]));
        };

        Page<LabTest> result = labTestRepository.findAll(specification,
                PageRequest.of(normalizePage(page), normalizeSize(size),
                        Sort.by(Sort.Order.asc("name"), Sort.Order.asc("id"))));
        return PageResponse.from(result, this::toDto);
    }

    @Transactional
    public LabDtos.LabTestDto create(LabDtos.LabTestRequest request) {
        Long organizationId = SecurityUtils.currentOrgId();
        Organization organization = organizationRepository.findById(organizationId)
                .orElseThrow(() -> ApiException.notFound("Organization"));
        Branch branch = resolveBranch(request.branchId(), organizationId);

        String code = request.code().trim().toUpperCase(Locale.ROOT);
        labTestRepository.findByOrganizationIdAndCodeIgnoreCase(organizationId, code)
                .ifPresent(existing -> {
                    throw ApiException.conflict("Lab test code already exists: " + code);
                });

        LabTest test = new LabTest();
        test.setOrganization(organization);
        test.setBranch(branch);
        apply(test, request, code);

        test = labTestRepository.save(test);
        audit(organizationId, branch == null ? null : branch.getId(), "LAB_TEST_CREATED",
                String.valueOf(test.getId()), "code=" + test.getCode());
        return toDto(test);
    }

    @Transactional
    public LabDtos.LabTestDto update(Long id, LabDtos.LabTestRequest request) {
        LabTest test = loadForWrite(id);
        Long organizationId = test.getOrganization().getId();
        Branch branch = resolveBranch(request.branchId(), organizationId);

        String code = request.code().trim().toUpperCase(Locale.ROOT);
        labTestRepository.findByOrganizationIdAndCodeIgnoreCase(organizationId, code)
                .filter(existing -> !existing.getId().equals(id))
                .ifPresent(existing -> {
                    throw ApiException.conflict("Lab test code already exists: " + code);
                });

        test.setBranch(branch);
        apply(test, request, code);

        test = labTestRepository.save(test);
        audit(organizationId, branch == null ? null : branch.getId(), "LAB_TEST_UPDATED",
                String.valueOf(test.getId()), "code=" + test.getCode());
        return toDto(test);
    }

    @Transactional
    public LabDtos.LabTestDto updateStatus(Long id, boolean active) {
        LabTest test = loadForWrite(id);
        test.setActive(active);
        test = labTestRepository.save(test);
        audit(test.getOrganization().getId(),
                test.getBranch() == null ? null : test.getBranch().getId(),
                "LAB_TEST_STATUS_CHANGED", String.valueOf(test.getId()), "active=" + active);
        return toDto(test);
    }

    private void apply(LabTest test, LabDtos.LabTestRequest request, String normalizedCode) {
        test.setCode(normalizedCode);
        test.setName(request.name().trim());
        test.setCategory(request.category().trim());
        test.setUnit(trimToNull(request.unit()));
        test.setReferenceRange(trimToNull(request.referenceRange()));
        test.setPrice(request.price());
        if (request.active() != null) {
            test.setActive(request.active());
        }
    }

    private LabTest loadForWrite(Long id) {
        LabTest test = labTestRepository.findById(id)
                .orElseThrow(() -> ApiException.notFound("Lab test"));
        SecurityUtils.assertOrganizationAccess(test.getOrganization().getId());
        if (test.getBranch() != null) {
            SecurityUtils.assertBranchAccess(test.getBranch().getId());
        }
        return test;
    }

    private Branch resolveBranch(Long branchId, Long organizationId) {
        if (branchId == null) {
            return null;
        }
        SecurityUtils.assertBranchAccess(branchId);
        Branch branch = branchRepository.findById(branchId)
                .orElseThrow(() -> ApiException.notFound("Branch"));
        if (!branch.getOrganization().getId().equals(organizationId)) {
            throw ApiException.badRequest("Branch does not belong to this organization");
        }
        return branch;
    }

    private LabDtos.LabTestDto toDto(LabTest test) {
        return new LabDtos.LabTestDto(
                test.getId(),
                test.getOrganization().getId(),
                test.getBranch() == null ? null : test.getBranch().getId(),
                test.getCode(),
                test.getName(),
                test.getCategory(),
                test.getUnit(),
                test.getReferenceRange(),
                test.getPrice(),
                test.isActive(),
                test.getCreatedAt(),
                test.getUpdatedAt());
    }

    private void audit(Long organizationId, Long branchId, String action, String entityId, String details) {
        UserPrincipal principal = SecurityUtils.currentPrincipal();
        auditService.record(new AuditService.AuditEntry(
                organizationId,
                branchId,
                principal.getUserId(),
                principal.getEmail(),
                action,
                "LabTest",
                entityId,
                details,
                CorrelationIdFilter.current(),
                null));
    }

    private int normalizePage(int page) {
        return Math.max(page, 0);
    }

    private int normalizeSize(int size) {
        if (size <= 0) {
            return 20;
        }
        return Math.min(size, MAX_PAGE_SIZE);
    }

    private String trimToNull(String value) {
        if (value == null) {
            return null;
        }
        String trimmed = value.trim();
        return trimmed.isEmpty() ? null : trimmed;
    }
}
