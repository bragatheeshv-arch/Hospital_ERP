package com.medicalerp.patient.service;

import com.medicalerp.appointment.dto.AppointmentDtos.AppointmentResponse;
import com.medicalerp.appointment.service.AppointmentService;
import com.medicalerp.branch.entity.Branch;
import com.medicalerp.branch.repository.BranchRepository;
import com.medicalerp.common.audit.AuditActions;
import com.medicalerp.common.audit.AuditService;
import com.medicalerp.common.correlation.CorrelationIdFilter;
import com.medicalerp.common.exception.ApiException;
import com.medicalerp.common.response.PageResponse;
import com.medicalerp.patient.dto.PatientDtos.IdentifierRequest;
import com.medicalerp.patient.dto.PatientDtos.PatientCreateRequest;
import com.medicalerp.patient.dto.PatientDtos.PatientIdentifierDto;
import com.medicalerp.patient.dto.PatientDtos.PatientResponse;
import com.medicalerp.patient.dto.PatientDtos.PatientSummaryDto;
import com.medicalerp.patient.dto.PatientDtos.PatientTimelineDto;
import com.medicalerp.patient.dto.PatientDtos.PatientUpdateRequest;
import com.medicalerp.patient.entity.Patient;
import com.medicalerp.patient.entity.PatientIdentifier;
import com.medicalerp.patient.repository.PatientIdentifierRepository;
import com.medicalerp.patient.repository.PatientRepository;
import com.medicalerp.role.entity.Permissions;
import com.medicalerp.role.entity.RoleCodes;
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
import org.springframework.web.context.request.RequestAttributes;
import org.springframework.web.context.request.RequestContextHolder;
import org.springframework.web.context.request.ServletRequestAttributes;

import java.time.LocalDate;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Optional;
import java.util.Set;

/**
 * Patient registry. Every read/write is branch-guarded; patient numbers are
 * allocated per branch as P-{BRANCHCODE}-{000001} and re-checked for
 * uniqueness before insert.
 */
@Service
public class PatientService {

    private static final int PATIENT_NUMBER_ATTEMPTS = 100;

    private final PatientRepository patientRepository;
    private final PatientIdentifierRepository identifierRepository;
    private final BranchRepository branchRepository;
    private final AppointmentService appointmentService;
    private final AuditService auditService;

    public PatientService(PatientRepository patientRepository,
                          PatientIdentifierRepository identifierRepository,
                          BranchRepository branchRepository,
                          AppointmentService appointmentService,
                          AuditService auditService) {
        this.patientRepository = patientRepository;
        this.identifierRepository = identifierRepository;
        this.branchRepository = branchRepository;
        this.appointmentService = appointmentService;
        this.auditService = auditService;
    }

    @Transactional(readOnly = true)
    public PageResponse<PatientSummaryDto> list(String search, Long branchId, Boolean active, int page, int size) {
        Long organizationId = SecurityUtils.currentOrgId();
        Set<Long> branchScope = resolveBranchScope(branchId);

        Specification<Patient> spec = (root, query, cb) -> {
            List<Predicate> predicates = new ArrayList<>();
            predicates.add(cb.equal(root.get("organization").get("id"), organizationId));
            if (branchScope != null) {
                predicates.add(root.get("branch").get("id").in(branchScope));
            }
            if (active != null) {
                predicates.add(cb.equal(root.get("active"), active));
            }
            if (search != null && !search.isBlank()) {
                String like = "%" + search.trim().toLowerCase(Locale.ROOT) + "%";
                predicates.add(cb.or(
                        cb.like(cb.lower(root.get("fullName")), like),
                        cb.like(cb.lower(root.get("patientNumber")), like),
                        cb.like(cb.lower(cb.coalesce(root.<String>get("phone"), "")), like),
                        cb.like(cb.lower(cb.coalesce(root.<String>get("email"), "")), like)));
            }
            return cb.and(predicates.toArray(new Predicate[0]));
        };

        Pageable pageable = PageRequest.of(Math.max(page, 0), clampSize(size),
                Sort.by(Sort.Direction.ASC, "fullName"));
        Page<Patient> result = patientRepository.findAll(spec, pageable);
        return PageResponse.from(result, this::toSummary);
    }

    @Transactional(readOnly = true)
    public List<PatientSummaryDto> lookup(String query, int limit) {
        UserPrincipal principal = SecurityUtils.currentPrincipal();
        if (!principal.hasPermission(Permissions.PATIENT_READ_ORG_WIDE)) {
            throw ApiException.denied("Organization-wide patient search requires PATIENT_READ_ORG_WIDE");
        }
        if (query == null || query.isBlank()) {
            return List.of();
        }
        Long organizationId = SecurityUtils.currentOrgId();
        String like = "%" + query.trim().toLowerCase(Locale.ROOT) + "%";

        Specification<Patient> spec = (root, q, cb) -> cb.and(
                cb.equal(root.get("organization").get("id"), organizationId),
                cb.equal(root.get("active"), true),
                cb.or(
                        cb.like(cb.lower(root.get("fullName")), like),
                        cb.like(cb.lower(root.get("patientNumber")), like),
                        cb.like(cb.lower(cb.coalesce(root.<String>get("phone"), "")), like)));

        Pageable pageable = PageRequest.of(0, clampLimit(limit), Sort.by(Sort.Direction.ASC, "fullName"));
        return patientRepository.findAll(spec, pageable).map(this::toSummary).getContent();
    }

    @Transactional
    public PatientResponse create(PatientCreateRequest request) {
        SecurityUtils.assertBranchAccess(request.branchId());
        Branch branch = branchRepository.findById(request.branchId())
                .orElseThrow(() -> ApiException.notFound("Branch"));
        SecurityUtils.assertOrganizationAccess(branch.getOrganization().getId());

        Patient patient = new Patient();
        patient.setOrganization(branch.getOrganization());
        patient.setBranch(branch);
        patient.setPatientNumber(nextPatientNumber(branch));
        applyProfile(patient,
                request.fullName(), request.dateOfBirth(), request.gender(), request.phone(),
                request.email(), request.address(), request.emergencyContactName(),
                request.emergencyContactPhone(), request.bloodGroup(), request.allergies());
        patient.setActive(true);
        patientRepository.save(patient);

        replaceIdentifiers(patient, branch, request.identifiers());
        audit(AuditActions.PATIENT_CREATED, patient,
                "Registered patient " + patient.getPatientNumber() + " (" + patient.getFullName() + ")");
        return toResponse(patient);
    }

    @Transactional
    public PatientResponse update(Long id, PatientUpdateRequest request) {
        Patient patient = loadAccessible(id);
        SecurityUtils.assertBranchAccess(request.branchId());
        if (!patient.getBranch().getId().equals(request.branchId())) {
            throw ApiException.badRequest(
                    "A patient cannot be moved to another branch; register a new patient record instead");
        }

        applyProfile(patient,
                request.fullName(), request.dateOfBirth(), request.gender(), request.phone(),
                request.email(), request.address(), request.emergencyContactName(),
                request.emergencyContactPhone(), request.bloodGroup(), request.allergies());
        if (request.active() != null) {
            patient.setActive(request.active());
        }
        patientRepository.save(patient);

        if (request.identifiers() != null) {
            replaceIdentifiers(patient, patient.getBranch(), request.identifiers());
        }
        audit(AuditActions.PATIENT_UPDATED, patient,
                "Updated patient profile " + patient.getPatientNumber());
        return toResponse(patient);
    }

    @Transactional(readOnly = true)
    public PatientResponse get(Long id) {
        return toResponse(loadAccessible(id));
    }

    @Transactional(readOnly = true)
    public PatientTimelineDto timeline(Long id) {
        Patient patient = loadAccessible(id);
        List<AppointmentResponse> appointments = appointmentService.historyForPatient(patient);
        return new PatientTimelineDto(toResponse(patient), appointments);
    }

    // ---------------------------------------------------------------- helpers

    private Patient loadAccessible(Long id) {
        Patient patient = patientRepository.findById(id)
                .orElseThrow(() -> ApiException.notFound("Patient"));
        SecurityUtils.assertOrganizationAccess(patient.getOrganization().getId());
        SecurityUtils.assertBranchAccess(patient.getBranch().getId());
        return patient;
    }

    private String nextPatientNumber(Branch branch) {
        Long organizationId = branch.getOrganization().getId();
        String prefix = "P-" + branch.getCode() + "-";
        Optional<Patient> latest = patientRepository
                .findTopByBranchIdAndPatientNumberStartingWithOrderByPatientNumberDesc(branch.getId(), prefix);
        long next = latest
                .map(Patient::getPatientNumber)
                .map(number -> number.substring(prefix.length()))
                .filter(suffix -> !suffix.isEmpty() && suffix.chars().allMatch(Character::isDigit))
                .map(suffix -> {
                    try {
                        return Long.parseLong(suffix) + 1L;
                    } catch (NumberFormatException ex) {
                        return 1L;
                    }
                })
                .orElse(1L);

        for (int attempt = 0; attempt < PATIENT_NUMBER_ATTEMPTS; attempt++) {
            String candidate = prefix + String.format("%06d", next + attempt);
            if (!patientRepository.existsByOrganizationIdAndPatientNumber(organizationId, candidate)) {
                return candidate;
            }
        }
        throw ApiException.conflict("Could not allocate a patient number for branch " + branch.getCode()
                + "; please retry");
    }

    private void applyProfile(Patient patient, String fullName, LocalDate dateOfBirth, String gender,
                              String phone, String email, String address, String emergencyContactName,
                              String emergencyContactPhone, String bloodGroup, String allergies) {
        patient.setFullName(fullName.trim());
        patient.setDateOfBirth(dateOfBirth);
        patient.setGender(clean(gender));
        patient.setPhone(clean(phone));
        patient.setEmail(clean(email));
        patient.setAddress(clean(address));
        patient.setEmergencyContactName(clean(emergencyContactName));
        patient.setEmergencyContactPhone(clean(emergencyContactPhone));
        patient.setBloodGroup(clean(bloodGroup));
        patient.setAllergies(clean(allergies));
    }

    private void replaceIdentifiers(Patient patient, Branch branch, List<IdentifierRequest> identifiers) {
        identifierRepository.deleteByPatientId(patient.getId());
        identifierRepository.flush();
        if (identifiers == null) {
            return;
        }
        Set<String> seen = new HashSet<>();
        for (IdentifierRequest request : identifiers) {
            String type = request.identifierType().trim();
            String value = request.identifierValue().trim();
            String dedupeKey = type.toUpperCase(Locale.ROOT) + "|" + value;
            if (!seen.add(dedupeKey)) {
                throw ApiException.badRequest("Duplicate identifier in request: " + type + " " + value);
            }
            if (identifierRepository.existsByBranchIdAndIdentifierTypeAndIdentifierValue(
                    branch.getId(), type, value)) {
                throw ApiException.conflict(
                        "Identifier " + type + " " + value + " is already registered at this branch");
            }
            PatientIdentifier identifier = new PatientIdentifier();
            identifier.setPatient(patient);
            identifier.setBranch(branch);
            identifier.setIdentifierType(type);
            identifier.setIdentifierValue(value);
            identifierRepository.save(identifier);
        }
    }

    private PatientSummaryDto toSummary(Patient patient) {
        return new PatientSummaryDto(
                patient.getId(),
                patient.getBranch().getId(),
                patient.getPatientNumber(),
                patient.getFullName(),
                patient.getDateOfBirth(),
                patient.getGender(),
                patient.getPhone(),
                patient.isActive());
    }

    private PatientResponse toResponse(Patient patient) {
        List<PatientIdentifierDto> identifiers = identifierRepository
                .findByPatientIdOrderByIdAsc(patient.getId()).stream()
                .map(identifier -> new PatientIdentifierDto(
                        identifier.getId(),
                        identifier.getBranch().getId(),
                        identifier.getIdentifierType(),
                        identifier.getIdentifierValue()))
                .toList();
        return new PatientResponse(
                patient.getId(),
                patient.getOrganization().getId(),
                patient.getBranch().getId(),
                patient.getBranch().getName(),
                patient.getPatientNumber(),
                patient.getFullName(),
                patient.getDateOfBirth(),
                patient.getGender(),
                patient.getPhone(),
                patient.getEmail(),
                patient.getAddress(),
                patient.getEmergencyContactName(),
                patient.getEmergencyContactPhone(),
                patient.getBloodGroup(),
                patient.getAllergies(),
                patient.isActive(),
                identifiers,
                patient.getCreatedAt(),
                patient.getUpdatedAt());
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

    private void audit(String action, Patient patient, String details) {
        UserPrincipal principal = SecurityUtils.currentPrincipal();
        auditService.record(new AuditService.AuditEntry(
                patient.getOrganization().getId(),
                patient.getBranch().getId(),
                principal.getUserId(),
                principal.getEmail(),
                action,
                "patient",
                String.valueOf(patient.getId()),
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

    private static int clampLimit(int limit) {
        return Math.min(Math.max(limit, 1), 50);
    }
}
