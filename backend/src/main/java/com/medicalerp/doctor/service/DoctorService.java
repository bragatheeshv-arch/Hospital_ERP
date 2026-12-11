package com.medicalerp.doctor.service;

import com.medicalerp.appointment.entity.Appointment;
import com.medicalerp.appointment.entity.AppointmentStatus;
import com.medicalerp.appointment.repository.AppointmentRepository;
import com.medicalerp.branch.entity.Branch;
import com.medicalerp.branch.repository.BranchRepository;
import com.medicalerp.common.exception.ApiException;
import com.medicalerp.common.response.PageResponse;
import com.medicalerp.department.entity.Department;
import com.medicalerp.department.repository.DepartmentRepository;
import com.medicalerp.doctor.dto.DoctorDtos.DoctorAvailabilityDto;
import com.medicalerp.doctor.dto.DoctorDtos.DoctorRequest;
import com.medicalerp.doctor.dto.DoctorDtos.DoctorResponse;
import com.medicalerp.doctor.dto.DoctorDtos.DoctorSlotDto;
import com.medicalerp.doctor.dto.DoctorDtos.DoctorSummaryDto;
import com.medicalerp.doctor.entity.Doctor;
import com.medicalerp.doctor.repository.DoctorRepository;
import com.medicalerp.role.entity.RoleCodes;
import com.medicalerp.security.SecurityUtils;
import com.medicalerp.security.UserPrincipal;
import com.medicalerp.user.entity.User;
import com.medicalerp.user.repository.UserRepository;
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
import java.util.Locale;
import java.util.Set;
import java.util.stream.Collectors;

/**
 * Doctor roster. Rows are branch resources: every read/write is branch-guarded
 * and a doctor's department must belong to the same branch as the doctor.
 */
@Service
public class DoctorService {

    private static final int SLOT_MINUTES = 30;
    private static final LocalTime SHIFT_START = LocalTime.of(9, 0);
    private static final LocalTime SHIFT_END = LocalTime.of(17, 0);

    private final DoctorRepository doctorRepository;
    private final BranchRepository branchRepository;
    private final DepartmentRepository departmentRepository;
    private final UserRepository userRepository;
    private final AppointmentRepository appointmentRepository;

    public DoctorService(DoctorRepository doctorRepository,
                         BranchRepository branchRepository,
                         DepartmentRepository departmentRepository,
                         UserRepository userRepository,
                         AppointmentRepository appointmentRepository) {
        this.doctorRepository = doctorRepository;
        this.branchRepository = branchRepository;
        this.departmentRepository = departmentRepository;
        this.userRepository = userRepository;
        this.appointmentRepository = appointmentRepository;
    }

    @Transactional(readOnly = true)
    public PageResponse<DoctorSummaryDto> list(Long branchId, Long departmentId, String search,
                                               int page, int size) {
        Long organizationId = SecurityUtils.currentOrgId();
        Set<Long> branchScope = resolveBranchScope(branchId);

        Specification<Doctor> spec = (root, query, cb) -> {
            List<Predicate> predicates = new ArrayList<>();
            predicates.add(cb.equal(root.get("organization").get("id"), organizationId));
            if (branchScope != null) {
                predicates.add(root.get("branch").get("id").in(branchScope));
            }
            if (departmentId != null) {
                predicates.add(cb.equal(root.get("department").get("id"), departmentId));
            }
            if (search != null && !search.isBlank()) {
                String like = "%" + search.trim().toLowerCase(Locale.ROOT) + "%";
                predicates.add(cb.or(
                        cb.like(cb.lower(root.get("fullName")), like),
                        cb.like(cb.lower(cb.coalesce(root.<String>get("specialization"), "")), like),
                        cb.like(cb.lower(cb.coalesce(root.<String>get("contactNumber"), "")), like)));
            }
            return cb.and(predicates.toArray(new Predicate[0]));
        };

        Pageable pageable = PageRequest.of(Math.max(page, 0), clampSize(size),
                Sort.by(Sort.Direction.ASC, "fullName"));
        Page<Doctor> result = doctorRepository.findAll(spec, pageable);
        return PageResponse.from(result, this::toSummary);
    }

    @Transactional
    public DoctorResponse create(DoctorRequest request) {
        SecurityUtils.assertBranchAccess(request.branchId());
        Branch branch = branchRepository.findById(request.branchId())
                .orElseThrow(() -> ApiException.notFound("Branch"));
        SecurityUtils.assertOrganizationAccess(branch.getOrganization().getId());

        Department department = resolveDepartment(request.departmentId(), branch);
        User user = resolveUser(request.userId(), branch, null);

        Doctor doctor = new Doctor();
        doctor.setOrganization(branch.getOrganization());
        doctor.setBranch(branch);
        doctor.setDepartment(department);
        doctor.setUser(user);
        apply(doctor, request);
        doctor.setEmploymentStatus(isBlank(request.employmentStatus()) ? "ACTIVE" : request.employmentStatus().trim());
        doctor.setAvailable(request.available() == null || request.available());
        doctorRepository.save(doctor);
        return toResponse(doctor);
    }

    @Transactional
    public DoctorResponse update(Long id, DoctorRequest request) {
        Doctor doctor = loadAccessible(id);
        SecurityUtils.assertBranchAccess(request.branchId());
        if (!doctor.getBranch().getId().equals(request.branchId())) {
            throw ApiException.badRequest(
                    "A doctor cannot be moved to another branch; create a new roster entry instead");
        }

        Department department = resolveDepartment(request.departmentId(), doctor.getBranch());
        User user = resolveUser(request.userId(), doctor.getBranch(), doctor.getId());

        doctor.setDepartment(department);
        doctor.setUser(user);
        apply(doctor, request);
        if (!isBlank(request.employmentStatus())) {
            doctor.setEmploymentStatus(request.employmentStatus().trim());
        }
        if (request.available() != null) {
            doctor.setAvailable(request.available());
        }
        doctorRepository.save(doctor);
        return toResponse(doctor);
    }

    @Transactional(readOnly = true)
    public DoctorResponse get(Long id) {
        return toResponse(loadAccessible(id));
    }

    @Transactional(readOnly = true)
    public DoctorAvailabilityDto availability(Long id, LocalDate date) {
        Doctor doctor = loadAccessible(id);
        LocalDate day = date == null ? LocalDate.now() : date;
        boolean open = doctor.isAvailable()
                && (doctor.getEmploymentStatus() == null
                || "ACTIVE".equalsIgnoreCase(doctor.getEmploymentStatus()));

        List<DoctorSlotDto> slots = new ArrayList<>();
        if (open) {
            Set<LocalTime> booked = appointmentRepository
                    .findByDoctorIdAndAppointmentDateAndStatusIn(id, day, AppointmentStatus.BLOCKING)
                    .stream()
                    .map(Appointment::getStartTime)
                    .collect(Collectors.toSet());
            LocalTime start = SHIFT_START;
            while (start.isBefore(SHIFT_END)) {
                LocalTime end = start.plusMinutes(SLOT_MINUTES);
                slots.add(new DoctorSlotDto(start, end, booked.contains(start)));
                start = end;
            }
        }
        return new DoctorAvailabilityDto(doctor.getId(), doctor.getFullName(), day, open,
                doctor.getEmploymentStatus(), slots);
    }

    // ---------------------------------------------------------------- helpers

    private Doctor loadAccessible(Long id) {
        Doctor doctor = doctorRepository.findById(id)
                .orElseThrow(() -> ApiException.notFound("Doctor"));
        SecurityUtils.assertOrganizationAccess(doctor.getOrganization().getId());
        SecurityUtils.assertBranchAccess(doctor.getBranch().getId());
        return doctor;
    }

    private Department resolveDepartment(Long departmentId, Branch branch) {
        Department department = departmentRepository.findById(departmentId)
                .orElseThrow(() -> ApiException.notFound("Department"));
        if (!department.getBranch().getId().equals(branch.getId())) {
            throw ApiException.badRequest("Department does not belong to the selected branch");
        }
        return department;
    }

    private User resolveUser(Long userId, Branch branch, Long currentDoctorId) {
        if (userId == null) {
            return null;
        }
        User user = userRepository.findById(userId)
                .orElseThrow(() -> ApiException.notFound("User"));
        if (!user.getOrganization().getId().equals(branch.getOrganization().getId())) {
            throw ApiException.badRequest("Linked user belongs to a different organization");
        }
        doctorRepository.findByUserId(userId).ifPresent(other -> {
            if (currentDoctorId == null || !other.getId().equals(currentDoctorId)) {
                throw ApiException.conflict("This user is already linked to another doctor profile");
            }
        });
        return user;
    }

    private void apply(Doctor doctor, DoctorRequest request) {
        doctor.setFullName(request.fullName().trim());
        doctor.setSpecialization(clean(request.specialization()));
        doctor.setQualification(clean(request.qualification()));
        doctor.setContactNumber(clean(request.contactNumber()));
        doctor.setEmail(clean(request.email()));
        doctor.setConsultationFee(request.consultationFee());
    }

    private DoctorSummaryDto toSummary(Doctor doctor) {
        return new DoctorSummaryDto(
                doctor.getId(),
                doctor.getBranch().getId(),
                doctor.getDepartment().getId(),
                doctor.getFullName(),
                doctor.getSpecialization(),
                doctor.getContactNumber(),
                doctor.getConsultationFee(),
                doctor.getEmploymentStatus(),
                doctor.isAvailable());
    }

    private DoctorResponse toResponse(Doctor doctor) {
        return new DoctorResponse(
                doctor.getId(),
                doctor.getOrganization().getId(),
                doctor.getBranch().getId(),
                doctor.getDepartment().getId(),
                doctor.getDepartment().getName(),
                doctor.getUser() == null ? null : doctor.getUser().getId(),
                doctor.getFullName(),
                doctor.getSpecialization(),
                doctor.getQualification(),
                doctor.getContactNumber(),
                doctor.getEmail(),
                doctor.getConsultationFee(),
                doctor.getEmploymentStatus(),
                doctor.isAvailable(),
                doctor.getCreatedAt(),
                doctor.getUpdatedAt());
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

    private static boolean isBlank(String value) {
        return value == null || value.trim().isEmpty();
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
