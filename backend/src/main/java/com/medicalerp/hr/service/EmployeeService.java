package com.medicalerp.hr.service;

import com.medicalerp.branch.entity.Branch;
import com.medicalerp.branch.repository.BranchRepository;
import com.medicalerp.common.audit.AuditActions;
import com.medicalerp.common.audit.AuditService;
import com.medicalerp.common.correlation.CorrelationIdFilter;
import com.medicalerp.common.exception.ApiException;
import com.medicalerp.common.response.PageResponse;
import com.medicalerp.department.entity.Department;
import com.medicalerp.department.repository.DepartmentRepository;
import com.medicalerp.hr.dto.HrDtos;
import com.medicalerp.hr.entity.AttendanceStatus;
import com.medicalerp.hr.entity.Employee;
import com.medicalerp.hr.entity.EmploymentStatus;
import com.medicalerp.hr.entity.LeaveStatus;
import com.medicalerp.hr.repository.AttendanceRepository;
import com.medicalerp.hr.repository.EmployeeRepository;
import com.medicalerp.hr.repository.LeaveRequestRepository;
import com.medicalerp.role.entity.Permissions;
import com.medicalerp.security.SecurityUtils;
import com.medicalerp.security.UserPrincipal;
import com.medicalerp.user.entity.User;
import com.medicalerp.user.repository.UserRepository;
import jakarta.persistence.EntityManager;
import jakarta.persistence.LockModeType;
import jakarta.persistence.criteria.Predicate;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Pageable;
import org.springframework.data.domain.Sort;
import org.springframework.data.jpa.domain.Specification;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.LocalDate;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * Employee registry. All reads/writes are branch-guarded; salary leaves the
 * process only when the caller holds SALARY_READ.
 */
@Service
public class EmployeeService {

    private final EmployeeRepository employeeRepository;
    private final AttendanceRepository attendanceRepository;
    private final LeaveRequestRepository leaveRequestRepository;
    private final BranchRepository branchRepository;
    private final DepartmentRepository departmentRepository;
    private final UserRepository userRepository;
    private final AuditService auditService;
    private final EntityManager entityManager;

    public EmployeeService(EmployeeRepository employeeRepository,
                           AttendanceRepository attendanceRepository,
                           LeaveRequestRepository leaveRequestRepository,
                           BranchRepository branchRepository,
                           DepartmentRepository departmentRepository,
                           UserRepository userRepository,
                           AuditService auditService,
                           EntityManager entityManager) {
        this.employeeRepository = employeeRepository;
        this.attendanceRepository = attendanceRepository;
        this.leaveRequestRepository = leaveRequestRepository;
        this.branchRepository = branchRepository;
        this.departmentRepository = departmentRepository;
        this.userRepository = userRepository;
        this.auditService = auditService;
        this.entityManager = entityManager;
    }

    @Transactional(readOnly = true)
    public PageResponse<HrDtos.EmployeeDto> search(Long branchId, Long departmentId,
                                                   EmploymentStatus status, String search,
                                                   int page, int size) {
        UserPrincipal principal = SecurityUtils.currentPrincipal();
        if (branchId != null) {
            SecurityUtils.assertBranchAccess(branchId);
        }

        final Long organizationId = principal.getOrganizationId();
        final Long branchFilter = branchId;
        final boolean superAdmin = principal.getRoleCodes().contains("SUPER_ADMIN");
        final Set<Long> accessibleBranches = principal.getBranchIds();
        final String term = (search == null || search.isBlank()) ? null : "%" + search.trim().toLowerCase() + "%";

        Specification<Employee> spec = (root, query, cb) -> {
            List<Predicate> predicates = new ArrayList<>();
            if (!superAdmin) {
                predicates.add(cb.equal(root.get("organization").get("id"), organizationId));
            }
            if (branchFilter != null) {
                predicates.add(cb.equal(root.get("branch").get("id"), branchFilter));
            } else if (!superAdmin) {
                if (accessibleBranches.isEmpty()) {
                    return cb.disjunction();
                }
                predicates.add(root.get("branch").get("id").in(accessibleBranches));
            }
            if (departmentId != null) {
                predicates.add(cb.equal(root.get("department").get("id"), departmentId));
            }
            if (status != null) {
                predicates.add(cb.equal(root.get("employmentStatus"), status));
            }
            if (term != null) {
                predicates.add(cb.or(
                        cb.like(cb.lower(root.get("fullName")), term),
                        cb.like(cb.lower(root.get("employeeNumber")), term),
                        cb.like(cb.lower(root.get("email")), term),
                        cb.like(cb.lower(root.get("phone")), term)
                ));
            }
            return cb.and(predicates.toArray(new Predicate[0]));
        };

        Pageable pageable = PageRequest.of(Math.max(page, 0), Math.min(Math.max(size, 1), 100),
                Sort.by(Sort.Direction.ASC, "employeeNumber"));
        Page<Employee> result = employeeRepository.findAll(spec, pageable);
        return PageResponse.from(result, this::toDto);
    }

    @Transactional(readOnly = true)
    public HrDtos.EmployeeView get(Long id) {
        return view(load(id), canReadSalary());
    }

    @Transactional
    public HrDtos.EmployeeView create(HrDtos.CreateEmployeeRequest request) {
        Branch branch = requireBranch(request.branchId());
        Department department = resolveDepartment(request.departmentId(), branch);
        validateUser(request.userId(), branch);

        boolean salaryVisible = canReadSalary();
        if (request.salary() != null && !salaryVisible) {
            throw ApiException.denied("SALARY_READ permission is required to record or change salary");
        }

        Employee employee = new Employee();
        employee.setOrganization(branch.getOrganization());
        employee.setBranch(branch);
        employee.setEmployeeNumber(nextEmployeeNumber(branch));
        employee.setUserId(request.userId());
        employee.setFullName(request.fullName().trim());
        employee.setGender(request.gender());
        employee.setDateOfBirth(request.dateOfBirth());
        employee.setPhone(request.phone());
        employee.setEmail(request.email());
        employee.setDepartment(department);
        employee.setDesignation(request.designation());
        employee.setEmploymentStatus(request.employmentStatus() == null
                ? EmploymentStatus.ACTIVE : request.employmentStatus());
        employee.setJoiningDate(request.joiningDate());
        employee.setSalary(salaryVisible ? request.salary() : null);
        employee.setActive(request.active() == null || request.active());

        employee = employeeRepository.save(employee);
        audit(employee, AuditActions.EMPLOYEE_CREATED,
                "Employee " + employee.getEmployeeNumber() + " created for branch " + branch.getCode());
        return view(employee, salaryVisible);
    }

    @Transactional
    public HrDtos.EmployeeView update(Long id, HrDtos.UpdateEmployeeRequest request) {
        Employee employee = load(id);
        Branch branch = requireBranch(request.branchId());
        Department department = resolveDepartment(request.departmentId(), branch);
        validateUser(request.userId(), branch);

        boolean salaryVisible = canReadSalary();
        if (request.salary() != null && !salaryVisible) {
            throw ApiException.denied("SALARY_READ permission is required to record or change salary");
        }

        employee.setOrganization(branch.getOrganization());
        employee.setBranch(branch);
        employee.setUserId(request.userId());
        employee.setFullName(request.fullName().trim());
        employee.setGender(request.gender());
        employee.setDateOfBirth(request.dateOfBirth());
        employee.setPhone(request.phone());
        employee.setEmail(request.email());
        employee.setDepartment(department);
        employee.setDesignation(request.designation());
        if (request.employmentStatus() != null) {
            employee.setEmploymentStatus(request.employmentStatus());
        }
        employee.setJoiningDate(request.joiningDate());
        if (salaryVisible && request.salary() != null) {
            employee.setSalary(request.salary());
        }
        if (request.active() != null) {
            employee.setActive(request.active());
        }

        employee = employeeRepository.save(employee);
        audit(employee, AuditActions.EMPLOYEE_UPDATED,
                "Employee " + employee.getEmployeeNumber() + " updated");
        return view(employee, salaryVisible);
    }

    @Transactional
    public HrDtos.EmployeeView changeStatus(Long id, HrDtos.EmployeeStatusRequest request) {
        Employee employee = load(id);
        employee.setEmploymentStatus(request.status());
        employee = employeeRepository.save(employee);
        audit(employee, AuditActions.EMPLOYEE_UPDATED,
                "Employment status changed to " + request.status());
        return view(employee, canReadSalary());
    }

    @Transactional(readOnly = true)
    public HrDtos.HrSummaryDto summary(Long branchId) {
        Long targetBranch = branchId != null ? branchId : SecurityUtils.requireDefaultBranch();
        SecurityUtils.assertBranchAccess(targetBranch);

        Map<String, Long> byStatus = new LinkedHashMap<>();
        for (EmploymentStatus status : EmploymentStatus.values()) {
            byStatus.put(status.name(),
                    employeeRepository.countByBranchIdAndEmploymentStatusAndActiveTrue(targetBranch, status));
        }
        LocalDate today = LocalDate.now();
        long present = attendanceRepository.countByBranchIdAndAttendanceDateAndStatusIn(
                targetBranch, today, List.of(AttendanceStatus.PRESENT, AttendanceStatus.LATE,
                        AttendanceStatus.HALF_DAY));
        long pending = leaveRequestRepository.countByBranchIdAndStatus(targetBranch, LeaveStatus.PENDING);
        long headcount = employeeRepository.countByBranchIdAndActiveTrue(targetBranch);

        return new HrDtos.HrSummaryDto(targetBranch, today, headcount, byStatus, present, pending);
    }

    // ------------------------------------------------------------------ helpers

    private Employee load(Long id) {
        Employee employee = employeeRepository.findById(id)
                .orElseThrow(() -> ApiException.notFound("Employee"));
        SecurityUtils.assertOrganizationAccess(employee.getOrganizationId());
        SecurityUtils.assertBranchAccess(employee.getBranchId());
        return employee;
    }

    private Branch requireBranch(Long branchId) {
        SecurityUtils.assertBranchAccess(branchId);
        Branch branch = branchRepository.findById(branchId)
                .orElseThrow(() -> ApiException.notFound("Branch"));
        UserPrincipal principal = SecurityUtils.currentPrincipal();
        if (!principal.getRoleCodes().contains("SUPER_ADMIN")
                && !branch.getOrganization().getId().equals(principal.getOrganizationId())) {
            throw ApiException.branchDenied();
        }
        return branch;
    }

    private Department resolveDepartment(Long departmentId, Branch branch) {
        if (departmentId == null) return null;
        Department department = departmentRepository.findById(departmentId)
                .orElseThrow(() -> ApiException.notFound("Department"));
        if (!department.getBranch().getId().equals(branch.getId())) {
            throw ApiException.badRequest("Department does not belong to the selected branch");
        }
        return department;
    }

    private void validateUser(Long userId, Branch branch) {
        if (userId == null) return;
        User user = userRepository.findById(userId)
                .orElseThrow(() -> ApiException.notFound("User"));
        if (!user.getOrganization().getId().equals(branch.getOrganization().getId())) {
            throw ApiException.badRequest("Linked user belongs to a different organization");
        }
    }

    /**
     * Serializes employee-number allocation per branch by locking the branch
     * row, then reads the highest suffix already issued. The unique key
     * (organization_id, employee_number) is the final guard.
     */
    private String nextEmployeeNumber(Branch branch) {
        Long organizationId = branch.getOrganization().getId();
        entityManager.find(Branch.class, branch.getId(), LockModeType.PESSIMISTIC_WRITE);

        String prefix = "EMP-" + branch.getCode() + "-";
        String max = employeeRepository.findMaxEmployeeNumber(organizationId, prefix);
        int sequence = 1;
        if (max != null && max.length() > prefix.length()) {
            try {
                sequence = Integer.parseInt(max.substring(prefix.length())) + 1;
            } catch (NumberFormatException ignored) {
                sequence = 1;
            }
        }
        String candidate = String.format("%s%04d", prefix, sequence);
        while (employeeRepository.existsByOrganizationIdAndEmployeeNumber(organizationId, candidate)) {
            sequence++;
            candidate = String.format("%s%04d", prefix, sequence);
        }
        return candidate;
    }

    private boolean canReadSalary() {
        return SecurityUtils.currentPrincipal().hasPermission(Permissions.SALARY_READ);
    }

    private HrDtos.EmployeeView view(Employee employee, boolean salaryVisible) {
        return salaryVisible ? toDetail(employee) : toDto(employee);
    }

    private HrDtos.EmployeeDto toDto(Employee employee) {
        return new HrDtos.EmployeeDto(
                employee.getId(),
                employee.getOrganizationId(),
                employee.getBranchId(),
                employee.getBranch().getCode(),
                employee.getBranch().getName(),
                employee.getEmployeeNumber(),
                employee.getUserId(),
                employee.getFullName(),
                employee.getGender(),
                employee.getDateOfBirth(),
                employee.getPhone(),
                employee.getEmail(),
                employee.getDepartmentId(),
                employee.getDepartment() == null ? null : employee.getDepartment().getName(),
                employee.getDesignation(),
                employee.getEmploymentStatus(),
                employee.getJoiningDate(),
                employee.isActive()
        );
    }

    private HrDtos.EmployeeDetailDto toDetail(Employee employee) {
        return new HrDtos.EmployeeDetailDto(
                employee.getId(),
                employee.getOrganizationId(),
                employee.getBranchId(),
                employee.getBranch().getCode(),
                employee.getBranch().getName(),
                employee.getEmployeeNumber(),
                employee.getUserId(),
                employee.getFullName(),
                employee.getGender(),
                employee.getDateOfBirth(),
                employee.getPhone(),
                employee.getEmail(),
                employee.getDepartmentId(),
                employee.getDepartment() == null ? null : employee.getDepartment().getName(),
                employee.getDesignation(),
                employee.getEmploymentStatus(),
                employee.getJoiningDate(),
                employee.getSalary(),
                employee.isActive()
        );
    }

    private void audit(Employee employee, String action, String details) {
        UserPrincipal principal = SecurityUtils.currentPrincipal();
        auditService.record(new AuditService.AuditEntry(
                employee.getOrganizationId(),
                employee.getBranchId(),
                principal.getUserId(),
                principal.getEmail(),
                action,
                "employee",
                String.valueOf(employee.getId()),
                details,
                CorrelationIdFilter.current(),
                null
        ));
    }
}
