package com.medicalerp.hr.service;

import com.medicalerp.common.audit.AuditActions;
import com.medicalerp.common.audit.AuditService;
import com.medicalerp.common.correlation.CorrelationIdFilter;
import com.medicalerp.common.exception.ApiException;
import com.medicalerp.common.response.PageResponse;
import com.medicalerp.hr.dto.HrDtos;
import com.medicalerp.hr.entity.Attendance;
import com.medicalerp.hr.entity.Employee;
import com.medicalerp.hr.repository.AttendanceRepository;
import com.medicalerp.hr.repository.EmployeeRepository;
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

import java.time.LocalDate;
import java.time.LocalTime;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Set;

/** Daily attendance recording and queries, one row per employee per day. */
@Service
public class AttendanceService {

    private final AttendanceRepository attendanceRepository;
    private final EmployeeRepository employeeRepository;
    private final AuditService auditService;

    public AttendanceService(AttendanceRepository attendanceRepository,
                             EmployeeRepository employeeRepository,
                             AuditService auditService) {
        this.attendanceRepository = attendanceRepository;
        this.employeeRepository = employeeRepository;
        this.auditService = auditService;
    }

    @Transactional
    public HrDtos.AttendanceDto record(HrDtos.AttendanceRecordRequest request) {
        Employee employee = requireEmployee(request.employeeId());
        validateTimes(request);
        if (attendanceRepository.existsByEmployeeIdAndAttendanceDate(employee.getId(), request.date())) {
            throw ApiException.conflict("Attendance already recorded for " + employee.getEmployeeNumber()
                    + " on " + request.date());
        }
        Attendance attendance = persist(employee, request);
        audit(attendance, AuditActions.ATTENDANCE_RECORDED,
                "Attendance " + attendance.getStatus() + " for " + employee.getEmployeeNumber()
                        + " on " + attendance.getAttendanceDate());
        return toDto(attendance);
    }

    /** Duplicates inside the payload and against the database are skipped, not fatal. */
    @Transactional
    public HrDtos.AttendanceBulkResult recordBulk(HrDtos.AttendanceBulkRequest request) {
        Set<String> seen = new HashSet<>();
        List<HrDtos.AttendanceDto> created = new ArrayList<>();
        int skipped = 0;

        for (HrDtos.AttendanceRecordRequest item : request.records()) {
            Employee employee = requireEmployee(item.employeeId());
            validateTimes(item);

            String key = employee.getId() + "|" + item.date();
            if (!seen.add(key)
                    || attendanceRepository.existsByEmployeeIdAndAttendanceDate(employee.getId(), item.date())) {
                skipped++;
                continue;
            }

            Attendance attendance = persist(employee, item);
            audit(attendance, AuditActions.ATTENDANCE_RECORDED,
                    "Attendance " + attendance.getStatus() + " for " + employee.getEmployeeNumber()
                            + " on " + attendance.getAttendanceDate() + " (bulk)");
            created.add(toDto(attendance));
        }
        return new HrDtos.AttendanceBulkResult(created.size(), skipped, created);
    }

    @Transactional(readOnly = true)
    public PageResponse<HrDtos.AttendanceDto> search(Long branchId, LocalDate date, Long employeeId,
                                                     int page, int size) {
        UserPrincipal principal = SecurityUtils.currentPrincipal();
        if (employeeId != null) {
            requireEmployee(employeeId);
        }
        if (branchId != null) {
            SecurityUtils.assertBranchAccess(branchId);
        }

        final Long branchFilter = branchId;
        final LocalDate dateFilter = date;
        final Long employeeFilter = employeeId;
        final boolean superAdmin = principal.getRoleCodes().contains("SUPER_ADMIN");
        final Set<Long> accessibleBranches = principal.getBranchIds();

        Specification<Attendance> spec = (root, query, cb) -> {
            List<Predicate> predicates = new ArrayList<>();
            if (branchFilter != null) {
                predicates.add(cb.equal(root.get("branch").get("id"), branchFilter));
            } else if (!superAdmin) {
                if (accessibleBranches.isEmpty()) {
                    return cb.disjunction();
                }
                predicates.add(root.get("branch").get("id").in(accessibleBranches));
            }
            if (dateFilter != null) {
                predicates.add(cb.equal(root.get("attendanceDate"), dateFilter));
            }
            if (employeeFilter != null) {
                predicates.add(cb.equal(root.get("employee").get("id"), employeeFilter));
            }
            return cb.and(predicates.toArray(new Predicate[0]));
        };

        Pageable pageable = PageRequest.of(Math.max(page, 0), Math.min(Math.max(size, 1), 100),
                Sort.by(Sort.Direction.DESC, "attendanceDate").and(Sort.by(Sort.Direction.ASC, "id")));
        Page<Attendance> result = attendanceRepository.findAll(spec, pageable);
        return PageResponse.from(result, this::toDto);
    }

    @Transactional(readOnly = true)
    public List<HrDtos.AttendanceDto> forEmployee(Long employeeId, LocalDate from, LocalDate to) {
        Employee employee = requireEmployee(employeeId);
        SecurityUtils.assertBranchAccess(employee.getBranchId());

        LocalDate end = to != null ? to : LocalDate.now();
        LocalDate start = from != null ? from : end.minusDays(30);
        if (start.isAfter(end)) {
            throw ApiException.badRequest("'from' must be on or before 'to'");
        }
        return attendanceRepository
                .findByEmployeeIdAndAttendanceDateBetweenOrderByAttendanceDateAsc(employeeId, start, end)
                .stream()
                .map(this::toDto)
                .toList();
    }

    // ------------------------------------------------------------------ helpers

    private Employee requireEmployee(Long employeeId) {
        Employee employee = employeeRepository.findById(employeeId)
                .orElseThrow(() -> ApiException.notFound("Employee"));
        SecurityUtils.assertOrganizationAccess(employee.getOrganizationId());
        SecurityUtils.assertBranchAccess(employee.getBranchId());
        return employee;
    }

    private void validateTimes(HrDtos.AttendanceRecordRequest request) {
        LocalTime checkIn = request.checkIn();
        LocalTime checkOut = request.checkOut();
        if (checkIn != null && checkOut != null && checkOut.isBefore(checkIn)) {
            throw ApiException.badRequest("checkOut must be at or after checkIn");
        }
    }

    private Attendance persist(Employee employee, HrDtos.AttendanceRecordRequest request) {
        Attendance attendance = new Attendance();
        attendance.setOrganization(employee.getOrganization());
        attendance.setBranch(employee.getBranch());
        attendance.setEmployee(employee);
        attendance.setAttendanceDate(request.date());
        attendance.setCheckIn(request.checkIn());
        attendance.setCheckOut(request.checkOut());
        attendance.setStatus(request.status());
        attendance.setNotes(request.notes());
        return attendanceRepository.save(attendance);
    }

    private HrDtos.AttendanceDto toDto(Attendance attendance) {
        Employee employee = attendance.getEmployee();
        return new HrDtos.AttendanceDto(
                attendance.getId(),
                attendance.getOrganizationId(),
                attendance.getBranchId(),
                employee.getId(),
                employee.getEmployeeNumber(),
                employee.getFullName(),
                attendance.getAttendanceDate(),
                attendance.getCheckIn(),
                attendance.getCheckOut(),
                attendance.getStatus(),
                attendance.getNotes()
        );
    }

    private void audit(Attendance attendance, String action, String details) {
        UserPrincipal principal = SecurityUtils.currentPrincipal();
        auditService.record(new AuditService.AuditEntry(
                attendance.getOrganizationId(),
                attendance.getBranchId(),
                principal.getUserId(),
                principal.getEmail(),
                action,
                "attendance",
                String.valueOf(attendance.getId()),
                details,
                CorrelationIdFilter.current(),
                null
        ));
    }
}
