package com.medicalerp.consultation.service;

import com.medicalerp.branch.entity.Branch;
import com.medicalerp.branch.repository.BranchRepository;
import com.medicalerp.common.audit.AuditActions;
import com.medicalerp.common.audit.AuditService;
import com.medicalerp.common.correlation.CorrelationIdFilter;
import com.medicalerp.common.exception.ApiException;
import com.medicalerp.common.exception.ErrorCode;
import com.medicalerp.common.response.PageResponse;
import com.medicalerp.consultation.dto.ConsultationDtos.AmendConsultationRequest;
import com.medicalerp.consultation.dto.ConsultationDtos.AmendConsultationResponse;
import com.medicalerp.consultation.dto.ConsultationDtos.ConsultationDto;
import com.medicalerp.consultation.dto.ConsultationDtos.CreateConsultationRequest;
import com.medicalerp.consultation.dto.ConsultationDtos.DiagnosisDto;
import com.medicalerp.consultation.dto.ConsultationDtos.DiagnosisInput;
import com.medicalerp.consultation.dto.ConsultationDtos.UpdateConsultationRequest;
import com.medicalerp.consultation.entity.Consultation;
import com.medicalerp.consultation.entity.ConsultationStatus;
import com.medicalerp.consultation.entity.Diagnosis;
import com.medicalerp.consultation.repository.ConsultationRepository;
import com.medicalerp.consultation.repository.DiagnosisRepository;
import com.medicalerp.role.entity.RoleCodes;
import com.medicalerp.security.SecurityUtils;
import com.medicalerp.security.UserPrincipal;
import jakarta.persistence.criteria.Predicate;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Sort;
import org.springframework.data.jpa.domain.Specification;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.context.request.RequestAttributes;
import org.springframework.web.context.request.RequestContextHolder;
import org.springframework.web.context.request.ServletRequestAttributes;

import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.stream.Collectors;

/**
 * Consultation authoring, finalization and amendment.
 *
 * <p>Finalized rows are immutable: {@link #finalize(Long)} stamps the clinical
 * record, {@link #amend(Long, AmendConsultationRequest)} writes a new AMENDED
 * row that points back at the original, and every plain update is refused with
 * {@link ErrorCode#IMMUTABLE_RECORD} once the row leaves DRAFT.</p>
 */
@Service
public class ConsultationService {

    private static final String ENTITY_TYPE = "CONSULTATION";
    private static final String IMMUTABLE_MESSAGE =
            "Finalized consultations cannot be edited; use amendment";

    private final ConsultationRepository consultationRepository;
    private final DiagnosisRepository diagnosisRepository;
    private final BranchRepository branchRepository;
    private final AuditService auditService;

    public ConsultationService(ConsultationRepository consultationRepository,
                               DiagnosisRepository diagnosisRepository,
                               BranchRepository branchRepository,
                               AuditService auditService) {
        this.consultationRepository = consultationRepository;
        this.diagnosisRepository = diagnosisRepository;
        this.branchRepository = branchRepository;
        this.auditService = auditService;
    }

    @Transactional
    public ConsultationDto create(CreateConsultationRequest request) {
        SecurityUtils.assertBranchAccess(request.branchId());
        validateBranch(request.branchId());

        Long currentUserId = SecurityUtils.currentUserId();
        Long doctorId = request.doctorId() == null ? currentUserId : request.doctorId();
        if (!doctorId.equals(currentUserId) && !isClinicalAdmin()) {
            throw ApiException.denied("Only an administrator can record a consultation for another doctor");
        }

        Consultation consultation = new Consultation();
        consultation.setOrganizationId(SecurityUtils.currentOrgId());
        consultation.setBranchId(request.branchId());
        consultation.setPatientId(request.patientId());
        consultation.setDoctorId(doctorId);
        consultation.setAppointmentId(request.appointmentId());
        consultation.setStatus(ConsultationStatus.DRAFT);
        consultation.setSymptoms(request.symptoms());
        consultation.setClinicalNotes(request.clinicalNotes());
        consultation.setDiagnosisSummary(request.diagnosisSummary());
        consultation.setFollowUpDate(request.followUpDate());
        consultation = consultationRepository.save(consultation);

        List<Diagnosis> diagnoses = saveDiagnoses(consultation, request.diagnoses());

        audit(AuditActions.CONSULTATION_CREATED, consultation,
                "Created consultation for patient " + consultation.getPatientId());
        return toDto(consultation, diagnoses);
    }

    @Transactional(readOnly = true)
    public ConsultationDto get(Long id) {
        Consultation consultation = require(id);
        assertReadable(consultation);
        return toDto(consultation, diagnosisRepository.findByConsultationIdOrderByIdAsc(id));
    }

    @Transactional(readOnly = true)
    public PageResponse<ConsultationDto> list(Long branchId,
                                              Long patientId,
                                              Long doctorId,
                                              ConsultationStatus status,
                                              LocalDate from,
                                              LocalDate to,
                                              int page,
                                              int size) {
        if (branchId != null) {
            SecurityUtils.assertBranchAccess(branchId);
        }
        Long organizationId = SecurityUtils.currentOrgId();
        Set<Long> allowedBranches = SecurityUtils.currentPrincipal().getBranchIds();
        boolean superAdmin = SecurityUtils.isSuperAdmin();

        Specification<Consultation> spec = (root, query, cb) -> {
            List<Predicate> predicates = new ArrayList<>();
            predicates.add(cb.equal(root.get("organizationId"), organizationId));
            if (branchId != null) {
                predicates.add(cb.equal(root.get("branchId"), branchId));
            } else if (!superAdmin) {
                if (allowedBranches.isEmpty()) return cb.disjunction();
                predicates.add(root.<Long>get("branchId").in(allowedBranches));
            }
            if (patientId != null) {
                predicates.add(cb.equal(root.get("patientId"), patientId));
            }
            if (doctorId != null) {
                predicates.add(cb.equal(root.get("doctorId"), doctorId));
            }
            if (status != null) {
                predicates.add(cb.equal(root.get("status"), status));
            }
            if (from != null) {
                predicates.add(cb.greaterThanOrEqualTo(root.<Instant>get("createdAt"),
                        from.atStartOfDay(ZoneOffset.UTC).toInstant()));
            }
            if (to != null) {
                predicates.add(cb.lessThan(root.<Instant>get("createdAt"),
                        to.plusDays(1).atStartOfDay(ZoneOffset.UTC).toInstant()));
            }
            return cb.and(predicates.toArray(new Predicate[0]));
        };

        Page<Consultation> result = consultationRepository.findAll(spec,
                PageRequest.of(Math.max(page, 0), Math.min(Math.max(size, 1), 200),
                        Sort.by(Sort.Direction.DESC, "createdAt")));

        List<Long> ids = result.getContent().stream().map(Consultation::getId).toList();
        Map<Long, List<Diagnosis>> byConsultation = ids.isEmpty()
                ? Map.<Long, List<Diagnosis>>of()
                : diagnosisRepository.findByConsultationIdInOrderByIdAsc(ids).stream()
                    .collect(Collectors.groupingBy(Diagnosis::getConsultationId,
                            LinkedHashMap::new, Collectors.toList()));

        return PageResponse.from(result,
                c -> toDto(c, byConsultation.getOrDefault(c.getId(), List.of())));
    }

    @Transactional
    public ConsultationDto update(Long id, UpdateConsultationRequest request) {
        Consultation consultation = require(id);
        assertReadable(consultation);
        ensureDraft(consultation);

        consultation.setSymptoms(request.symptoms());
        consultation.setClinicalNotes(request.clinicalNotes());
        consultation.setDiagnosisSummary(request.diagnosisSummary());
        consultation.setFollowUpDate(request.followUpDate());
        consultation = consultationRepository.save(consultation);

        List<Diagnosis> diagnoses;
        if (request.diagnoses() != null) {
            diagnosisRepository.deleteByConsultationId(id);
            diagnoses = saveDiagnoses(consultation, request.diagnoses());
        } else {
            diagnoses = diagnosisRepository.findByConsultationIdOrderByIdAsc(id);
        }
        return toDto(consultation, diagnoses);
    }

    @Transactional
    public ConsultationDto finalize(Long id) {
        Consultation consultation = require(id);
        assertReadable(consultation);
        if (consultation.getStatus() != ConsultationStatus.DRAFT) {
            throw ApiException.conflict("Consultation " + id + " is not in DRAFT status");
        }

        consultation.setStatus(ConsultationStatus.FINALIZED);
        consultation.setFinalizedAt(Instant.now());
        consultation.setFinalizedBy(SecurityUtils.currentUserId());
        consultation = consultationRepository.save(consultation);

        audit(AuditActions.CONSULTATION_FINALIZED, consultation,
                "Finalized consultation " + consultation.getId());
        return toDto(consultation, diagnosisRepository.findByConsultationIdOrderByIdAsc(id));
    }

    /**
     * Writes a new AMENDED consultation carrying the clinical content of the
     * original. The original row is never mutated; the new row records
     * {@code amendedFromId} and the mandatory amendment reason.
     */
    @Transactional
    public AmendConsultationResponse amend(Long id, AmendConsultationRequest request) {
        Consultation original = require(id);
        assertReadable(original);
        if (original.getStatus() == ConsultationStatus.DRAFT) {
            throw ApiException.badRequest("A draft consultation must be finalized before it can be amended");
        }

        List<Diagnosis> originalDiagnoses = diagnosisRepository.findByConsultationIdOrderByIdAsc(id);

        Consultation amended = new Consultation();
        amended.setOrganizationId(original.getOrganizationId());
        amended.setBranchId(original.getBranchId());
        amended.setPatientId(original.getPatientId());
        amended.setDoctorId(original.getDoctorId());
        amended.setAppointmentId(original.getAppointmentId());
        amended.setStatus(ConsultationStatus.AMENDED);
        amended.setSymptoms(original.getSymptoms());
        amended.setClinicalNotes(original.getClinicalNotes());
        amended.setDiagnosisSummary(original.getDiagnosisSummary());
        amended.setFollowUpDate(original.getFollowUpDate());
        amended.setAmendmentReason(request.amendmentReason().trim());
        amended.setAmendedFromId(original.getId());
        amended.setFinalizedAt(Instant.now());
        amended.setFinalizedBy(SecurityUtils.currentUserId());
        amended = consultationRepository.save(amended);

        List<Diagnosis> copied = new ArrayList<>();
        for (Diagnosis source : originalDiagnoses) {
            Diagnosis diagnosis = new Diagnosis();
            diagnosis.setOrganizationId(amended.getOrganizationId());
            diagnosis.setBranchId(amended.getBranchId());
            diagnosis.setConsultationId(amended.getId());
            diagnosis.setCode(source.getCode());
            diagnosis.setDescription(source.getDescription());
            diagnosis.setPrimaryDiagnosis(source.isPrimaryDiagnosis());
            copied.add(diagnosisRepository.save(diagnosis));
        }

        audit(AuditActions.CONSULTATION_AMENDED, amended,
                "Amended consultation " + original.getId() + ": " + amended.getAmendmentReason());
        return new AmendConsultationResponse(original.getId(), toDto(amended, copied));
    }

    private Consultation require(Long id) {
        return consultationRepository.findById(id)
                .orElseThrow(() -> ApiException.notFound("Consultation " + id));
    }

    private void assertReadable(Consultation consultation) {
        SecurityUtils.assertBranchAccess(consultation.getBranchId());
        SecurityUtils.assertOrganizationAccess(consultation.getOrganizationId());
    }

    private void validateBranch(Long branchId) {
        Branch branch = branchRepository.findById(branchId)
                .orElseThrow(() -> ApiException.badRequest("Unknown branch " + branchId));
        if (!SecurityUtils.isSuperAdmin()
                && !branch.getOrganization().getId().equals(SecurityUtils.currentOrgId())) {
            throw new ApiException(ErrorCode.ORGANIZATION_ACCESS_DENIED, HttpStatus.FORBIDDEN,
                    "Branch does not belong to your organization");
        }
    }

    private void ensureDraft(Consultation consultation) {
        if (consultation.getStatus() != ConsultationStatus.DRAFT) {
            throw new ApiException(ErrorCode.IMMUTABLE_RECORD, HttpStatus.CONFLICT, IMMUTABLE_MESSAGE);
        }
    }

    private boolean isClinicalAdmin() {
        Set<String> roles = SecurityUtils.currentPrincipal().getRoleCodes();
        return roles.contains(RoleCodes.SUPER_ADMIN)
                || roles.contains(RoleCodes.ORGANIZATION_ADMIN)
                || roles.contains(RoleCodes.BRANCH_ADMIN);
    }

    private List<Diagnosis> saveDiagnoses(Consultation consultation, List<DiagnosisInput> inputs) {
        List<Diagnosis> saved = new ArrayList<>();
        if (inputs == null) return saved;
        for (DiagnosisInput input : inputs) {
            Diagnosis diagnosis = new Diagnosis();
            diagnosis.setOrganizationId(consultation.getOrganizationId());
            diagnosis.setBranchId(consultation.getBranchId());
            diagnosis.setConsultationId(consultation.getId());
            diagnosis.setCode(input.code() == null ? null : input.code().trim());
            diagnosis.setDescription(input.description().trim());
            diagnosis.setPrimaryDiagnosis(input.primary());
            saved.add(diagnosisRepository.save(diagnosis));
        }
        return saved;
    }

    private ConsultationDto toDto(Consultation consultation, List<Diagnosis> diagnoses) {
        List<DiagnosisDto> diagnosisDtos = diagnoses.stream()
                .map(d -> new DiagnosisDto(d.getId(), d.getCode(), d.getDescription(), d.isPrimaryDiagnosis()))
                .toList();
        return new ConsultationDto(
                consultation.getId(),
                consultation.getOrganizationId(),
                consultation.getBranchId(),
                consultation.getPatientId(),
                consultation.getDoctorId(),
                consultation.getAppointmentId(),
                consultation.getStatus().name(),
                consultation.getSymptoms(),
                consultation.getClinicalNotes(),
                consultation.getDiagnosisSummary(),
                consultation.getFollowUpDate(),
                consultation.getFinalizedAt(),
                consultation.getFinalizedBy(),
                consultation.getAmendmentReason(),
                consultation.getAmendedFromId(),
                diagnosisDtos,
                consultation.getCreatedAt(),
                consultation.getUpdatedAt()
        );
    }

    private void audit(String action, Consultation consultation, String details) {
        UserPrincipal principal = SecurityUtils.currentPrincipal();
        auditService.record(new AuditService.AuditEntry(
                consultation.getOrganizationId(),
                consultation.getBranchId(),
                principal.getUserId(),
                principal.getEmail(),
                action,
                ENTITY_TYPE,
                String.valueOf(consultation.getId()),
                details,
                CorrelationIdFilter.current(),
                clientIp()
        ));
    }

    private String clientIp() {
        RequestAttributes attributes = RequestContextHolder.getRequestAttributes();
        if (attributes instanceof ServletRequestAttributes servletRequestAttributes) {
            return servletRequestAttributes.getRequest().getRemoteAddr();
        }
        return null;
    }
}
