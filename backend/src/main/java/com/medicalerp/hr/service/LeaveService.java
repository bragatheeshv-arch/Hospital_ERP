package com.medicalerp.hr.service;

import com.medicalerp.common.audit.AuditActions;
import com.medicalerp.common.audit.AuditService;
import com.medicalerp.common.correlation.CorrelationIdFilter;
import com.medicalerp.common.exception.ApiException;
import com.medicalerp.common.response.PageResponse;
import com.medicalerp.hr.dto.HrDtos;
import com.medicalerp.hr.entity.Employee;
import com.medicalerp.hr.entity.LeaveRequest;
import com.medicalerp.hr.entity.LeaveStatus;
import com.medicalerp.hr.repository.EmployeeRepository;
import com.medicalerp.hr.repository.LeaveRequestRepository;
import com.medicalerp.security.SecurityUtils;
import com.medicalerp.security.UserPrincipal;
import jakarta.persistence.criteria.Predicate;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Pageable;
import org.springframework.data.domain.Sort;
import org.springframework.data.jpa.domain.Specification;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;
import java.time.LocalDate;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.List;
import java.util.Set;

/** Leave lifecycle: request, approval, rejection, cancellation. */
@Service
public class LeaveService {

    private final LeaveRequestRepository leaveRequestRepository;
    private final EmployeeRepository employeeRepository;
    private final AuditService auditService;

    public LeaveService(LeaveRequestRepository leaveRequestRepository,
                        EmployeeRepository employeeRepository,
                        AuditService auditService) {
        this.leaveRequestRepository = leaveRequestRepository;
        this.employeeRepository = employeeRepository;
        this.auditService = auditService;
    }

    @Transactional
    public HrDtos.LeaveRequestDto create(HrDtos.CreateLeaveRequest request) {
        Employee employee = requireEmployee(request.employeeId());
        if (request.endDate().isBefore(request.startDate())) {
            throw ApiException.badRequest("endDate must be on or after startDate");
        }

        boolean overlapsApproved = leaveRequestRepository
                .existsByEmployeeIdAndStatusAndStartDateLessThanEqualAndEndDateGreaterThanEqual(
                        employee.getId(), LeaveStatus.APPROVED, request.endDate(), request.startDate());
        if (overlapsApproved) {
            throw ApiException.conflict("Overlapping approved leave");
        }

        int days = (int) ChronoUnit.DAYS.between(request.startDate(), request.endDate()) + 1;

        LeaveRequest leave = new LeaveRequest();
        leave.setOrganization(employee.getOrganization());
        leave.setBranch(employee.getBranch());
        leave.setEmployee(employee);
        leave.setLeaveType(request.leaveType());
        leave.setStartDate(request.startDate());
        leave.setEndDate(request.endDate());
        leave.setDays(days);
        leave.setReason(request.reason());
        leave.setStatus(LeaveStatus.PENDING);

        leave = leaveRequestRepository.save(leave);
        audit(leave, AuditActions.LEAVE_REQUESTED,
                "Leave requested by " + employee.getEmployeeNumber() + " for " + days + " day(s)");
        return toDto(leave);
    }

    @Transactional
    public HrDtos.LeaveRequestDto approve(Long id, String note) {
        LeaveRequest leave = load(id);
        if (leave.getStatus() != LeaveStatus.PENDING) {
            throw ApiException.badRequest("Only pending leave requests can be approved");
        }

        boolean overlapsApproved = leaveRequestRepository
                .existsByEmployeeIdAndStatusAndStartDateLessThanEqualAndEndDateGreaterThanEqualAndIdNot(
                        leave.getEmployee().getId(), LeaveStatus.APPROVED,
                        leave.getEndDate(), leave.getStartDate(), leave.getId());
        if (overlapsApproved) {
            throw ApiException.conflict("Overlapping approved leave");
        }

        leave.setStatus(LeaveStatus.APPROVED);
        leave.setDecidedBy(SecurityUtils.currentUserId());
        leave.setDecidedAt(Instant.now());
        leave.setDecisionNote(note);

        leave = leaveRequestRepository.save(leave);
        audit(leave, AuditActions.LEAVE_DECIDED,
                "Leave " + leave.getId() + " approved for " + leave.getEmployee().getEmployeeNumber());
        return toDto(leave);
    }

    @Transactional
    public HrDtos.LeaveRequestDto reject(Long id, String note) {
        LeaveRequest leave = load(id);
        if (leave.getStatus() != LeaveStatus.PENDING) {
            throw ApiException.badRequest("Only pending leave requests can be rejected");
        }

        leave.setStatus(LeaveStatus.REJECTED);
        leave.setDecidedBy(SecurityUtils.currentUserId());
        leave.setDecidedAt(Instant.now());
        leave.setDecisionNote(note);

        leave = leaveRequestRepository.save(leave);
        audit(leave, AuditActions.LEAVE_DECIDED,
                "Leave " + leave.getId() + " rejected for " + leave.getEmployee().getEmployeeNumber());
        return toDto(leave);
    }

    @Transactional
    public HrDtos.LeaveRequestDto cancel(Long id) {
        LeaveRequest leave = load(id);
        if (leave.getStatus() != LeaveStatus.PENDING && leave.getStatus() != LeaveStatus.APPROVED) {
            throw ApiException.badRequest("Only pending or approved leave requests can be cancelled");
        }

        leave.setStatus(LeaveStatus.CANCELLED);
        leave.setDecidedBy(SecurityUtils.currentUserId());
        leave.setDecidedAt(Instant.now());

        leave = leaveRequestRepository.save(leave);
        audit(leave, AuditActions.LEAVE_DECIDED,
                "Leave " + leave.getId() + " cancelled for " + leave.getEmployee().getEmployeeNumber());
        return toDto(leave);
    }

    @Transactional(readOnly = true)
    public PageResponse<HrDtos.LeaveRequestDto> search(Long branchId, LeaveStatus status,
                                                       Long employeeId, int page, int size) {
        UserPrincipal principal = SecurityUtils.currentPrincipal();
        if (employeeId != null) {
            requireEmployee(employeeId);
        }
        if (branchId != null) {
            SecurityUtils.assertBranchAccess(branchId);
        }

        final Long branchFilter = branchId;
        final LeaveStatus statusFilter = status;
        final Long employeeFilter = employeeId;
        final boolean superAdmin = principal.getRoleCodes().contains("SUPER_ADMIN");
        final Set<Long> accessibleBranches = principal.getBranchIds();

        Specification<LeaveRequest> spec = (root, query, cb) -> {
            List<Predicate> predicates = new ArrayList<>();
            if (branchFilter != null) {
                predicates.add(cb.equal(root.get("branch").get("id"), branchFilter));
            } else if (!superAdmin) {
                if (accessibleBranches.isEmpty()) {
                    return cb.disjunction();
                }
                predicates.add(root.get("branch").get("id").in(accessibleBranches));
            }
            if (statusFilter != null) {
                predicates.add(cb.equal(root.get("status"), statusFilter));
            }
            if (employeeFilter != null) {
                predicates.add(cb.equal(root.get("employee").get("id"), employeeFilter));
            }
            return cb.and(predicates.toArray(new Predicate[0]));
        };

        Pageable pageable = PageRequest.of(Math.max(page, 0), Math.min(Math.max(size, 1), 100),
                Sort.by(Sort.Direction.DESC, "createdAt"));
        Page<LeaveRequest> result = leaveRequestRepository.findAll(spec, pageable);
        return PageResponse.from(result, this::toDto);
    }

    // ------------------------------------------------------------------ helpers

    private LeaveRequest load(Long id) {
        LeaveRequest leave = leaveRequestRepository.findById(id)
                .orElseThrow(() -> ApiException.notFound("Leave request"));
        SecurityUtils.assertOrganizationAccess(leave.getOrganizationId());
        SecurityUtils.assertBranchAccess(leave.getBranchId());
        return leave;
    }

    private Employee requireEmployee(Long employeeId) {
        Employee employee = employeeRepository.findById(employeeId)
                .orElseThrow(() -> ApiException.notFound("Employee"));
        SecurityUtils.assertOrganizationAccess(employee.getOrganizationId());
        SecurityUtils.assertBranchAccess(employee.getBranchId());
        return employee;
    }

    private HrDtos.LeaveRequestDto toDto(LeaveRequest leave) {
        Employee employee = leave.getEmployee();
        return new HrDtos.LeaveRequestDto(
                leave.getId(),
                leave.getOrganizationId(),
                leave.getBranchId(),
                employee.getId(),
                employee.getEmployeeNumber(),
                employee.getFullName(),
                leave.getLeaveType(),
                leave.getStartDate(),
                leave.getEndDate(),
                leave.getDays(),
                leave.getReason(),
                leave.getStatus(),
                leave.getDecidedBy(),
                leave.getDecidedAt(),
                leave.getDecisionNote()
        );
    }

    private void audit(LeaveRequest leave, String action, String details) {
        UserPrincipal principal = SecurityUtils.currentPrincipal();
        auditService.record(new AuditService.AuditEntry(
                leave.getOrganizationId(),
                leave.getBranchId(),
                principal.getUserId(),
                principal.getEmail(),
                action,
                "leave_request",
                String.valueOf(leave.getId()),
                details,
                CorrelationIdFilter.current(),
                null
        ));
    }
}
