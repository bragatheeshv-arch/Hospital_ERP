package com.medicalerp.appointment.service;

import com.medicalerp.appointment.dto.AppointmentDtos.AppointmentCreateRequest;
import com.medicalerp.appointment.dto.AppointmentDtos.AppointmentResponse;
import com.medicalerp.appointment.dto.AppointmentDtos.AppointmentStatusRequest;
import com.medicalerp.appointment.dto.AppointmentDtos.AppointmentUpdateRequest;
import com.medicalerp.appointment.entity.Appointment;
import com.medicalerp.appointment.entity.AppointmentStatus;
import com.medicalerp.appointment.repository.AppointmentRepository;
import com.medicalerp.branch.entity.Branch;
import com.medicalerp.branch.repository.BranchRepository;
import com.medicalerp.common.audit.AuditActions;
import com.medicalerp.common.audit.AuditService;
import com.medicalerp.common.correlation.CorrelationIdFilter;
import com.medicalerp.common.exception.ApiException;
import com.medicalerp.common.exception.ErrorCode;
import com.medicalerp.common.response.PageResponse;
import com.medicalerp.department.entity.Department;
import com.medicalerp.department.repository.DepartmentRepository;
import com.medicalerp.doctor.entity.Doctor;
import com.medicalerp.doctor.repository.DoctorRepository;
import com.medicalerp.patient.entity.Patient;
import com.medicalerp.patient.repository.PatientRepository;
import com.medicalerp.role.entity.RoleCodes;
import com.medicalerp.security.SecurityUtils;
import com.medicalerp.security.UserPrincipal;
import jakarta.persistence.criteria.Predicate;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Pageable;
import org.springframework.data.domain.Sort;
import org.springframework.data.jpa.domain.Specification;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.context.request.RequestAttributes;
import org.springframework.web.context.request.RequestContextHolder;
import org.springframework.web.context.request.ServletRequestAttributes;

import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.LocalTime;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Set;

/**
 * Appointment booking. Slot integrity has two layers: the service re-checks
 * doctor + date + start time against non-terminal statuses inside the write
 * transaction, and the database unique key uk_appt_doctor_slot is the last
 * line of defence against races.
 */
@Service
public class AppointmentService {

    /** Default consultation length when the caller does not supply an end time. */
    private static final int SLOT_MINUTES = 30;

    private final AppointmentRepository appointmentRepository;
    private final PatientRepository patientRepository;
    private final DoctorRepository doctorRepository;
    private final DepartmentRepository departmentRepository;
    private final BranchRepository branchRepository;
    private final AuditService auditService;

    public AppointmentService(AppointmentRepository appointmentRepository,
                              PatientRepository patientRepository,
                              DoctorRepository doctorRepository,
                              DepartmentRepository departmentRepository,
                              BranchRepository branchRepository,
                              AuditService auditService) {
        this.appointmentRepository = appointmentRepository;
        this.patientRepository = patientRepository;
        this.doctorRepository = doctorRepository;
        this.departmentRepository = departmentRepository;
        this.branchRepository = branchRepository;
        this.auditService = auditService;
    }

    @Transactional(readOnly = true)
    public PageResponse<AppointmentResponse> list(Long branchId, Long doctorId, Long patientId,
                                                  LocalDate date, AppointmentStatus status,
                                                  int page, int size) {
        Long organizationId = SecurityUtils.currentOrgId();
        Set<Long> branchScope = resolveBranchScope(branchId);

        Specification<Appointment> spec = (root, query, cb) -> {
            List<Predicate> predicates = new ArrayList<>();
            predicates.add(cb.equal(root.get("organization").get("id"), organizationId));
            if (branchScope != null) {
                predicates.add(root.get("branch").get("id").in(branchScope));
            }
            if (doctorId != null) {
                predicates.add(cb.equal(root.get("doctor").get("id"), doctorId));
            }
            if (patientId != null) {
                predicates.add(cb.equal(root.get("patient").get("id"), patientId));
            }
            if (date != null) {
                predicates.add(cb.equal(root.get("appointmentDate"), date));
            }
            if (status != null) {
                predicates.add(cb.equal(root.get("status"), status));
            }
            return cb.and(predicates.toArray(new Predicate[0]));
        };

        Pageable pageable = PageRequest.of(Math.max(page, 0), clampSize(size),
                Sort.by(Sort.Direction.DESC, "appointmentDate")
                        .and(Sort.by(Sort.Direction.ASC, "startTime")));
        Page<Appointment> result = appointmentRepository.findAll(spec, pageable);
        return PageResponse.from(result, this::toResponse);
    }

    @Transactional(readOnly = true)
    public AppointmentResponse get(Long id) {
        return toResponse(loadAccessible(id));
    }

    @Transactional
    public AppointmentResponse create(AppointmentCreateRequest request) {
        SecurityUtils.assertBranchAccess(request.branchId());
        Branch branch = branchRepository.findById(request.branchId())
                .orElseThrow(() -> ApiException.notFound("Branch"));
        SecurityUtils.assertOrganizationAccess(branch.getOrganization().getId());

        Patient patient = patientRepository.findById(request.patientId())
                .orElseThrow(() -> ApiException.notFound("Patient"));
        if (!patient.getBranch().getId().equals(branch.getId())) {
            throw ApiException.badRequest("Patient does not belong to the selected branch");
        }
        if (!patient.isActive()) {
            throw ApiException.badRequest("Cannot book an appointment for an inactive patient");
        }

        Doctor doctor = doctorRepository.findById(request.doctorId())
                .orElseThrow(() -> ApiException.notFound("Doctor"));
        if (!doctor.getBranch().getId().equals(branch.getId())) {
            throw ApiException.badRequest("Doctor does not belong to the selected branch");
        }
        if (!doctor.isAvailable()) {
            throw ApiException.badRequest("Doctor is not accepting appointments");
        }

        Department department = resolveDepartment(request.departmentId(), doctor, branch);
        LocalTime endTime = resolveEndTime(request.startTime(), request.endTime());
        assertNotPast(request.appointmentDate(), request.startTime());
        assertSlotFree(doctor.getId(), request.appointmentDate(), request.startTime(), null);

        Appointment appointment = new Appointment();
        appointment.setOrganization(branch.getOrganization());
        appointment.setBranch(branch);
        appointment.setPatient(patient);
        appointment.setDoctor(doctor);
        appointment.setDepartment(department);
        appointment.setAppointmentDate(request.appointmentDate());
        appointment.setStartTime(request.startTime());
        appointment.setEndTime(endTime);
        appointment.setStatus(AppointmentStatus.SCHEDULED);
        appointment.setReason(clean(request.reason()));
        appointment.setNotes(clean(request.notes()));
        appointment.setCreatedBy(SecurityUtils.currentUserId());
        saveGuardingSlot(appointment);

        audit(AuditActions.APPOINTMENT_CREATED, appointment,
                "Booked patient " + patient.getPatientNumber() + " with " + doctor.getFullName()
                        + " on " + appointment.getAppointmentDate() + " " + appointment.getStartTime());
        return toResponse(appointment);
    }

    @Transactional
    public AppointmentResponse update(Long id, AppointmentUpdateRequest request) {
        Appointment appointment = loadAccessible(id);
        if (appointment.getStatus().isTerminal()) {
            throw ApiException.badRequest(
                    "A " + appointment.getStatus() + " appointment cannot be rescheduled");
        }

        Doctor doctor = doctorRepository.findById(request.doctorId())
                .orElseThrow(() -> ApiException.notFound("Doctor"));
        if (!doctor.getBranch().getId().equals(appointment.getBranch().getId())) {
            throw ApiException.badRequest("Doctor does not belong to this appointment's branch");
        }
        if (!doctor.isAvailable()) {
            throw ApiException.badRequest("Doctor is not accepting appointments");
        }

        Department department = resolveDepartment(request.departmentId(), doctor, appointment.getBranch());
        LocalTime endTime = resolveEndTime(request.startTime(), request.endTime());
        assertNotPast(request.appointmentDate(), request.startTime());
        assertSlotFree(doctor.getId(), request.appointmentDate(), request.startTime(), appointment.getId());

        String previous = appointment.getAppointmentDate() + " " + appointment.getStartTime()
                + " with " + appointment.getDoctor().getFullName();
        appointment.setDoctor(doctor);
        appointment.setDepartment(department);
        appointment.setAppointmentDate(request.appointmentDate());
        appointment.setStartTime(request.startTime());
        appointment.setEndTime(endTime);
        appointment.setReason(clean(request.reason()));
        appointment.setNotes(clean(request.notes()));
        saveGuardingSlot(appointment);

        audit(AuditActions.APPOINTMENT_RESCHEDULED, appointment,
                "Rescheduled from " + previous + " to " + appointment.getAppointmentDate()
                        + " " + appointment.getStartTime() + " with " + doctor.getFullName());
        return toResponse(appointment);
    }

    @Transactional
    public AppointmentResponse updateStatus(Long id, AppointmentStatusRequest request) {
        Appointment appointment = loadAccessible(id);
        AppointmentStatus current = appointment.getStatus();
        AppointmentStatus target = request.status();

        if (target == current) {
            return toResponse(appointment);
        }
        if (current.isTerminal()) {
            throw ApiException.badRequest(
                    "Appointment is already " + current + " and its status cannot change");
        }
        if (!current.canTransitionTo(target)) {
            throw ApiException.badRequest("Invalid status transition " + current + " -> " + target);
        }

        appointment.setStatus(target);
        appointmentRepository.save(appointment);

        String details = current + " -> " + target
                + (request.note() == null || request.note().isBlank() ? "" : " (" + request.note().trim() + ")");
        audit(AuditActions.APPOINTMENT_STATUS_CHANGED, appointment, details);
        return toResponse(appointment);
    }

    @Transactional(readOnly = true)
    public List<AppointmentResponse> today(Long branchId) {
        LocalDate day = LocalDate.now();
        Set<Long> branchScope = resolveBranchScope(branchId);
        List<Appointment> rows;
        if (branchScope == null) {
            rows = appointmentRepository.findByOrganizationIdAndAppointmentDateOrderByStartTimeAsc(
                    SecurityUtils.currentOrgId(), day);
        } else if (branchScope.size() == 1) {
            rows = appointmentRepository.findByBranchIdAndAppointmentDateOrderByStartTimeAsc(
                    branchScope.iterator().next(), day);
        } else {
            rows = appointmentRepository.findByBranchIdInAndAppointmentDateOrderByStartTimeAsc(branchScope, day);
        }
        return rows.stream().map(this::toResponse).toList();
    }

    /**
     * Appointment history for one patient, used by the patient timeline.
     * Authorization was already established by the caller, but the branch
     * guard is repeated here because this method reads branch-scoped rows.
     */
    @Transactional(readOnly = true)
    public List<AppointmentResponse> historyForPatient(Patient patient) {
        SecurityUtils.assertBranchAccess(patient.getBranch().getId());
        return appointmentRepository.findByPatientIdOrderByAppointmentDateDescStartTimeDesc(patient.getId())
                .stream().map(this::toResponse).toList();
    }

    // ---------------------------------------------------------------- helpers

    private Appointment loadAccessible(Long id) {
        Appointment appointment = appointmentRepository.findById(id)
                .orElseThrow(() -> ApiException.notFound("Appointment"));
        SecurityUtils.assertOrganizationAccess(appointment.getOrganization().getId());
        SecurityUtils.assertBranchAccess(appointment.getBranch().getId());
        return appointment;
    }

    private Department resolveDepartment(Long departmentId, Doctor doctor, Branch branch) {
        if (departmentId == null) {
            return doctor.getDepartment();
        }
        Department department = departmentRepository.findById(departmentId)
                .orElseThrow(() -> ApiException.notFound("Department"));
        if (!department.getBranch().getId().equals(branch.getId())) {
            throw ApiException.badRequest("Department does not belong to the selected branch");
        }
        return department;
    }

    private LocalTime resolveEndTime(LocalTime startTime, LocalTime endTime) {
        if (endTime == null) {
            return startTime.plusMinutes(SLOT_MINUTES);
        }
        if (!endTime.isAfter(startTime)) {
            throw ApiException.badRequest("Appointment end time must be after start time");
        }
        return endTime;
    }

    private void assertNotPast(LocalDate date, LocalTime startTime) {
        if (LocalDateTime.of(date, startTime).isBefore(LocalDateTime.now())) {
            throw ApiException.badRequest("Appointment slot is in the past");
        }
    }

    private void assertSlotFree(Long doctorId, LocalDate date, LocalTime startTime, Long excludeAppointmentId) {
        boolean taken = excludeAppointmentId == null
                ? appointmentRepository.existsByDoctorIdAndAppointmentDateAndStartTimeAndStatusIn(
                        doctorId, date, startTime, AppointmentStatus.BLOCKING)
                : appointmentRepository.existsByDoctorIdAndAppointmentDateAndStartTimeAndStatusInAndIdNot(
                        doctorId, date, startTime, AppointmentStatus.BLOCKING, excludeAppointmentId);
        if (taken) {
            throw doubleBooking();
        }
    }

    private void saveGuardingSlot(Appointment appointment) {
        try {
            appointmentRepository.saveAndFlush(appointment);
        } catch (DataIntegrityViolationException ex) {
            throw doubleBooking();
        }
    }

    private ApiException doubleBooking() {
        return new ApiException(ErrorCode.DOUBLE_BOOKING, HttpStatus.CONFLICT,
                "That doctor already has an appointment in this slot");
    }

    private Set<Long> resolveBranchScope(Long branchId) {
        if (branchId != null) {
            SecurityUtils.assertBranchAccess(branchId);
            return Set.of(branchId);
        }
        UserPrincipal principal = SecurityUtils.currentPrincipal();
        if (principal.getRoleCodes().contains(RoleCodes.SUPER_ADMIN)) {
            return null;
        }
        Set<Long> branchIds = principal.getBranchIds();
        if (branchIds.isEmpty()) {
            throw ApiException.denied("Your account is not assigned to any branch");
        }
        return new HashSet<>(branchIds);
    }

    private AppointmentResponse toResponse(Appointment appointment) {
        return new AppointmentResponse(
                appointment.getId(),
                appointment.getOrganization().getId(),
                appointment.getBranch().getId(),
                appointment.getPatient().getId(),
                appointment.getPatient().getPatientNumber(),
                appointment.getPatient().getFullName(),
                appointment.getDoctor().getId(),
                appointment.getDoctor().getFullName(),
                appointment.getDepartment().getId(),
                appointment.getDepartment().getName(),
                appointment.getAppointmentDate(),
                appointment.getStartTime(),
                appointment.getEndTime(),
                appointment.getStatus(),
                appointment.getReason(),
                appointment.getNotes(),
                appointment.getCreatedBy(),
                appointment.getCreatedAt(),
                appointment.getUpdatedAt());
    }

    private void audit(String action, Appointment appointment, String details) {
        UserPrincipal principal = SecurityUtils.currentPrincipal();
        auditService.record(new AuditService.AuditEntry(
                appointment.getOrganization().getId(),
                appointment.getBranch().getId(),
                principal.getUserId(),
                principal.getEmail(),
                action,
                "appointment",
                String.valueOf(appointment.getId()),
                details,
                CorrelationIdFilter.current(),
                clientIp()));
    }

    private String clientIp() {
        RequestAttributes attributes = RequestContextHolder.getRequestAttributes();
        if (attributes instanceof ServletRequestAttributes servletRequest) {
            return servletRequest.getRequest().getRemoteAddr();
        }
        return null;
    }

    private static String clean(String value) {
        if (value == null) return null;
        String trimmed = value.trim();
        return trimmed.isEmpty() ? null : trimmed;
    }

    private static int clampSize(int size) {
        return Math.min(Math.max(size, 1), 100);
    }
}
