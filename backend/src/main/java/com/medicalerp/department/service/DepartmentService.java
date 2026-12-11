package com.medicalerp.department.service;

import com.medicalerp.branch.entity.Branch;
import com.medicalerp.branch.repository.BranchRepository;
import com.medicalerp.common.audit.AuditActions;
import com.medicalerp.common.audit.AuditService;
import com.medicalerp.common.correlation.CorrelationIdFilter;
import com.medicalerp.common.exception.ApiException;
import com.medicalerp.department.dto.DepartmentDtos.CreateDepartmentRequest;
import com.medicalerp.department.dto.DepartmentDtos.DepartmentDto;
import com.medicalerp.department.dto.DepartmentDtos.DepartmentStatusRequest;
import com.medicalerp.department.dto.DepartmentDtos.UpdateDepartmentRequest;
import com.medicalerp.department.entity.Department;
import com.medicalerp.department.repository.DepartmentRepository;
import com.medicalerp.security.SecurityUtils;
import com.medicalerp.security.UserPrincipal;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.context.request.RequestAttributes;
import org.springframework.web.context.request.RequestContextHolder;
import org.springframework.web.context.request.ServletRequestAttributes;

import java.util.List;
import java.util.Locale;

@Service
public class DepartmentService {

    private final DepartmentRepository departmentRepository;
    private final BranchRepository branchRepository;
    private final AuditService auditService;

    public DepartmentService(DepartmentRepository departmentRepository,
                             BranchRepository branchRepository,
                             AuditService auditService) {
        this.departmentRepository = departmentRepository;
        this.branchRepository = branchRepository;
        this.auditService = auditService;
    }

    @Transactional(readOnly = true)
    public List<DepartmentDto> listByBranch(Long branchId) {
        SecurityUtils.assertBranchAccess(branchId);
        return departmentRepository.findByBranchIdOrderByNameAsc(branchId)
                .stream().map(this::toDto).toList();
    }

    @Transactional
    public DepartmentDto create(Long branchId, CreateDepartmentRequest request) {
        SecurityUtils.assertBranchAccess(branchId);
        Branch branch = branchRepository.findById(branchId)
                .orElseThrow(() -> ApiException.notFound("Branch"));
        SecurityUtils.assertOrganizationAccess(branch.getOrganization().getId());

        String code = request.code().trim().toUpperCase(Locale.ROOT);
        if (departmentRepository.existsByBranchIdAndCode(branchId, code)) {
            throw ApiException.conflict("Department code already exists in this branch: " + code);
        }
        Department department = new Department();
        department.setBranch(branch);
        department.setCode(code);
        department.setName(request.name().trim());
        department.setKind(normalizeKind(request.kind()));
        department.setActive(true);
        Department saved = departmentRepository.save(department);

        recordAudit(branch.getOrganization().getId(), branchId, AuditActions.DEPARTMENT_CREATED, saved.getId(),
                "code=" + saved.getCode() + ", name=" + saved.getName());
        return toDto(saved);
    }

    @Transactional
    public DepartmentDto update(Long id, UpdateDepartmentRequest request) {
        Department department = find(id);
        Long branchId = department.getBranch().getId();
        SecurityUtils.assertBranchAccess(branchId);
        SecurityUtils.assertOrganizationAccess(department.getBranch().getOrganization().getId());

        department.setName(request.name().trim());
        department.setKind(normalizeKind(request.kind()));
        Department saved = departmentRepository.save(department);

        recordAudit(department.getBranch().getOrganization().getId(), branchId, AuditActions.DEPARTMENT_UPDATED,
                saved.getId(), "code=" + saved.getCode() + ", kind=" + saved.getKind());
        return toDto(saved);
    }

    @Transactional
    public DepartmentDto changeStatus(Long id, DepartmentStatusRequest request) {
        Department department = find(id);
        Long branchId = department.getBranch().getId();
        SecurityUtils.assertBranchAccess(branchId);
        SecurityUtils.assertOrganizationAccess(department.getBranch().getOrganization().getId());

        department.setActive(Boolean.TRUE.equals(request.active()));
        Department saved = departmentRepository.save(department);

        recordAudit(department.getBranch().getOrganization().getId(), branchId, AuditActions.DEPARTMENT_UPDATED,
                saved.getId(), "active=" + saved.isActive());
        return toDto(saved);
    }

    private Department find(Long id) {
        return departmentRepository.findById(id).orElseThrow(() -> ApiException.notFound("Department"));
    }

    private static String normalizeKind(String kind) {
        return kind == null || kind.isBlank() ? "CLINICAL" : kind.trim().toUpperCase(Locale.ROOT);
    }

    private DepartmentDto toDto(Department department) {
        return new DepartmentDto(
                department.getId(),
                department.getBranch().getId(),
                department.getBranch().getName(),
                department.getName(),
                department.getCode(),
                department.getKind(),
                department.isActive(),
                department.getCreatedAt(),
                department.getUpdatedAt()
        );
    }

    private void recordAudit(Long organizationId, Long branchId, String action, Long entityId, String details) {
        UserPrincipal principal = SecurityUtils.currentPrincipal();
        auditService.record(new AuditService.AuditEntry(
                organizationId,
                branchId,
                principal.getUserId(),
                principal.getEmail(),
                action,
                "department",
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
