package com.medicalerp.branch.service;

import com.medicalerp.branch.dto.BranchDtos.BranchDto;
import com.medicalerp.branch.dto.BranchDtos.BranchStatusRequest;
import com.medicalerp.branch.dto.BranchDtos.BranchSummaryDto;
import com.medicalerp.branch.dto.BranchDtos.CreateBranchRequest;
import com.medicalerp.branch.dto.BranchDtos.UpdateBranchRequest;
import com.medicalerp.branch.entity.Branch;
import com.medicalerp.branch.repository.BranchRepository;
import com.medicalerp.common.audit.AuditActions;
import com.medicalerp.common.audit.AuditService;
import com.medicalerp.common.correlation.CorrelationIdFilter;
import com.medicalerp.common.exception.ApiException;
import com.medicalerp.common.response.PageResponse;
import com.medicalerp.organization.entity.Organization;
import com.medicalerp.organization.repository.OrganizationRepository;
import com.medicalerp.role.entity.RoleCodes;
import com.medicalerp.security.SecurityUtils;
import com.medicalerp.security.UserPrincipal;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Sort;
import org.springframework.data.jpa.domain.Specification;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.context.request.RequestAttributes;
import org.springframework.web.context.request.RequestContextHolder;
import org.springframework.web.context.request.ServletRequestAttributes;

import java.util.Comparator;
import java.util.List;
import java.util.Locale;
import java.util.Set;

@Service
public class BranchService {

    private static final int MAX_PAGE_SIZE = 100;

    private final BranchRepository branchRepository;
    private final OrganizationRepository organizationRepository;
    private final AuditService auditService;

    public BranchService(BranchRepository branchRepository,
                         OrganizationRepository organizationRepository,
                         AuditService auditService) {
        this.branchRepository = branchRepository;
        this.organizationRepository = organizationRepository;
        this.auditService = auditService;
    }

    @Transactional(readOnly = true)
    public PageResponse<BranchDto> list(String search, Boolean active, int page, int size) {
        UserPrincipal principal = SecurityUtils.currentPrincipal();
        Long organizationId = principal.getOrganizationId();

        Specification<Branch> spec = (root, query, cb) ->
                cb.equal(root.get("organization").get("id"), organizationId);

        String needle = search == null ? "" : search.trim().toLowerCase(Locale.ROOT);
        if (!needle.isEmpty()) {
            String like = "%" + needle + "%";
            spec = spec.and((root, query, cb) -> cb.or(
                    cb.like(cb.lower(root.get("name")), like),
                    cb.like(cb.lower(root.get("code")), like),
                    cb.like(cb.lower(root.get("city")), like)
            ));
        }
        if (active != null) {
            spec = spec.and((root, query, cb) -> cb.equal(root.get("active"), active));
        }
        if (!principal.hasRole(RoleCodes.SUPER_ADMIN)) {
            Set<Long> branchIds = principal.getBranchIds();
            spec = spec.and((root, query, cb) -> branchIds.isEmpty()
                    ? cb.disjunction()
                    : root.get("id").in(branchIds));
        }

        Page<Branch> result = branchRepository.findAll(spec,
                PageRequest.of(normalizePage(page), normalizeSize(size), Sort.by(Sort.Direction.ASC, "name")));
        return PageResponse.from(result, this::toDto);
    }

    @Transactional(readOnly = true)
    public List<BranchSummaryDto> accessible() {
        UserPrincipal principal = SecurityUtils.currentPrincipal();
        List<Branch> branches;
        if (principal.hasRole(RoleCodes.SUPER_ADMIN)) {
            branches = branchRepository.findByOrganizationIdOrderByNameAsc(principal.getOrganizationId());
        } else {
            branches = new java.util.ArrayList<>(branchRepository.findAllById(principal.getBranchIds()));
            branches.sort(Comparator.comparing(Branch::getName, String.CASE_INSENSITIVE_ORDER));
        }
        return branches.stream()
                .filter(branch -> branch.getOrganization().getId().equals(principal.getOrganizationId()))
                .filter(Branch::isActive)
                .map(this::toSummary)
                .toList();
    }

    @Transactional(readOnly = true)
    public BranchDto get(Long id) {
        SecurityUtils.assertBranchAccess(id);
        Branch branch = find(id);
        SecurityUtils.assertOrganizationAccess(branch.getOrganization().getId());
        return toDto(branch);
    }

    @Transactional
    public BranchDto create(CreateBranchRequest request) {
        Long organizationId = request.organizationId() != null
                ? request.organizationId()
                : SecurityUtils.currentOrgId();
        SecurityUtils.assertOrganizationAccess(organizationId);

        Organization organization = organizationRepository.findById(organizationId)
                .orElseThrow(() -> ApiException.notFound("Organization"));
        String code = request.code().trim().toUpperCase(Locale.ROOT);
        if (branchRepository.existsByOrganizationIdAndCode(organizationId, code)) {
            throw ApiException.conflict("Branch code already exists in this organization: " + code);
        }

        Branch branch = new Branch();
        branch.setOrganization(organization);
        branch.setCode(code);
        applyProfile(branch, request.name(), request.address(), request.city(), request.state(),
                request.postalCode(), request.contactNumber(), request.email(), request.timezone());
        branch.setActive(true);
        Branch saved = branchRepository.save(branch);

        recordAudit(organizationId, saved.getId(), AuditActions.BRANCH_CREATED, saved.getId(),
                "code=" + saved.getCode() + ", name=" + saved.getName());
        return toDto(saved);
    }

    @Transactional
    public BranchDto update(Long id, UpdateBranchRequest request) {
        SecurityUtils.assertBranchAccess(id);
        Branch branch = find(id);
        SecurityUtils.assertOrganizationAccess(branch.getOrganization().getId());

        applyProfile(branch, request.name(), request.address(), request.city(), request.state(),
                request.postalCode(), request.contactNumber(), request.email(), request.timezone());
        Branch saved = branchRepository.save(branch);

        recordAudit(saved.getOrganization().getId(), saved.getId(), AuditActions.BRANCH_UPDATED, saved.getId(),
                "code=" + saved.getCode());
        return toDto(saved);
    }

    @Transactional
    public BranchDto changeStatus(Long id, BranchStatusRequest request) {
        SecurityUtils.assertBranchAccess(id);
        Branch branch = find(id);
        SecurityUtils.assertOrganizationAccess(branch.getOrganization().getId());

        boolean target = Boolean.TRUE.equals(request.active());
        Long organizationId = branch.getOrganization().getId();
        if (!target && branch.isActive()
                && branchRepository.countByOrganizationIdAndActiveTrue(organizationId) <= 1) {
            throw ApiException.badRequest("Cannot deactivate the last active branch of the organization");
        }
        branch.setActive(target);
        Branch saved = branchRepository.save(branch);

        recordAudit(organizationId, saved.getId(), AuditActions.BRANCH_STATUS_CHANGED, saved.getId(),
                "active=" + target);
        return toDto(saved);
    }

    private Branch find(Long id) {
        return branchRepository.findById(id).orElseThrow(() -> ApiException.notFound("Branch"));
    }

    private void applyProfile(Branch branch, String name, String address, String city, String state,
                              String postalCode, String contactNumber, String email, String timezone) {
        branch.setName(name.trim());
        branch.setAddress(address);
        branch.setCity(city);
        branch.setState(state);
        branch.setPostalCode(postalCode);
        branch.setContactNumber(contactNumber);
        branch.setEmail(email);
        branch.setTimezone(timezone == null || timezone.isBlank() ? "UTC" : timezone.trim());
    }

    private BranchDto toDto(Branch branch) {
        Organization organization = branch.getOrganization();
        return new BranchDto(
                branch.getId(),
                organization.getId(),
                organization.getName(),
                branch.getName(),
                branch.getCode(),
                branch.getAddress(),
                branch.getCity(),
                branch.getState(),
                branch.getPostalCode(),
                branch.getContactNumber(),
                branch.getEmail(),
                branch.getTimezone(),
                branch.isActive(),
                branch.getCreatedAt(),
                branch.getUpdatedAt()
        );
    }

    private BranchSummaryDto toSummary(Branch branch) {
        return new BranchSummaryDto(branch.getId(), branch.getName(), branch.getCode(),
                branch.getCity(), branch.isActive());
    }

    private static int normalizePage(int page) {
        return Math.max(page, 0);
    }

    private static int normalizeSize(int size) {
        if (size <= 0) return 20;
        return Math.min(size, MAX_PAGE_SIZE);
    }

    private void recordAudit(Long organizationId, Long branchId, String action, Long entityId, String details) {
        UserPrincipal principal = SecurityUtils.currentPrincipal();
        auditService.record(new AuditService.AuditEntry(
                organizationId,
                branchId,
                principal.getUserId(),
                principal.getEmail(),
                action,
                "branch",
                entityId == null ? null : String.valueOf(entityId),
                details,
                CorrelationIdFilter.current(),
                currentIp()
        ));
    }

    private static String currentIp() {
        RequestAttributes attributes = RequestContextHolder.getRequestAttributes();
        if (attributes instanceof ServletRequestAttributes servlet) {
            return servlet.getRequest().getRemoteAddr();
        }
        return null;
    }
}
