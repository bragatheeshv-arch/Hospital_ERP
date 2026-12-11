package com.medicalerp.consultation.service;

import com.medicalerp.common.audit.AuditActions;
import com.medicalerp.common.audit.AuditService;
import com.medicalerp.common.correlation.CorrelationIdFilter;
import com.medicalerp.common.exception.ApiException;
import com.medicalerp.common.exception.ErrorCode;
import com.medicalerp.common.response.PageResponse;
import com.medicalerp.consultation.dto.PrescriptionDtos.CancelPrescriptionRequest;
import com.medicalerp.consultation.dto.PrescriptionDtos.CreatePrescriptionRequest;
import com.medicalerp.consultation.dto.PrescriptionDtos.PrescriptionDto;
import com.medicalerp.consultation.dto.PrescriptionDtos.PrescriptionItemDto;
import com.medicalerp.consultation.dto.PrescriptionDtos.PrescriptionItemInput;
import com.medicalerp.consultation.dto.PrescriptionDtos.UpdatePrescriptionRequest;
import com.medicalerp.consultation.entity.Consultation;
import com.medicalerp.consultation.entity.Prescription;
import com.medicalerp.consultation.entity.PrescriptionItem;
import com.medicalerp.consultation.entity.PrescriptionStatus;
import com.medicalerp.consultation.repository.ConsultationRepository;
import com.medicalerp.consultation.repository.PrescriptionItemRepository;
import com.medicalerp.consultation.repository.PrescriptionRepository;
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
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.stream.Collectors;

/**
 * Prescription authoring and issuing. A prescription is editable only while
 * DRAFT; issuing stamps {@code issuedAt} and exposes it to pharmacy through
 * {@link #pendingDispense(Long)}.
 */
@Service
public class PrescriptionService {

    private static final String ENTITY_TYPE = "PRESCRIPTION";
    private static final String ACTION_UPDATED = "PRESCRIPTION_UPDATED";
    private static final String ACTION_ISSUED = "PRESCRIPTION_ISSUED";
    private static final String ACTION_CANCELLED = "PRESCRIPTION_CANCELLED";

    private final PrescriptionRepository prescriptionRepository;
    private final PrescriptionItemRepository prescriptionItemRepository;
    private final ConsultationRepository consultationRepository;
    private final AuditService auditService;

    public PrescriptionService(PrescriptionRepository prescriptionRepository,
                               PrescriptionItemRepository prescriptionItemRepository,
                               ConsultationRepository consultationRepository,
                               AuditService auditService) {
        this.prescriptionRepository = prescriptionRepository;
        this.prescriptionItemRepository = prescriptionItemRepository;
        this.consultationRepository = consultationRepository;
        this.auditService = auditService;
    }

    @Transactional
    public PrescriptionDto createForConsultation(Long consultationId, CreatePrescriptionRequest request) {
        Consultation consultation = consultationRepository.findById(consultationId)
                .orElseThrow(() -> ApiException.notFound("Consultation " + consultationId));
        SecurityUtils.assertOrganizationAccess(consultation.getOrganizationId());
        SecurityUtils.assertBranchAccess(consultation.getBranchId());

        Prescription prescription = new Prescription();
        prescription.setOrganizationId(consultation.getOrganizationId());
        prescription.setBranchId(consultation.getBranchId());
        prescription.setConsultationId(consultation.getId());
        prescription.setPatientId(consultation.getPatientId());
        prescription.setDoctorId(consultation.getDoctorId());
        prescription.setStatus(PrescriptionStatus.DRAFT);
        prescription.setNotes(request.notes());
        prescription = prescriptionRepository.save(prescription);

        List<PrescriptionItem> items = saveItems(prescription, request.items());

        audit(AuditActions.PRESCRIPTION_CREATED, prescription,
                "Created prescription for consultation " + consultation.getId());
        return toDto(prescription, items);
    }

    @Transactional(readOnly = true)
    public PrescriptionDto get(Long id) {
        Prescription prescription = require(id);
        assertReadable(prescription);
        return toDto(prescription,
                prescriptionItemRepository.findByPrescriptionIdOrderByIdAsc(id));
    }

    @Transactional(readOnly = true)
    public PageResponse<PrescriptionDto> list(Long branchId,
                                              Long patientId,
                                              PrescriptionStatus status,
                                              int page,
                                              int size) {
        if (branchId != null) {
            SecurityUtils.assertBranchAccess(branchId);
        }
        Long organizationId = SecurityUtils.currentOrgId();
        Set<Long> allowedBranches = SecurityUtils.currentPrincipal().getBranchIds();
        boolean superAdmin = SecurityUtils.isSuperAdmin();

        Specification<Prescription> spec = (root, query, cb) -> {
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
            if (status != null) {
                predicates.add(cb.equal(root.get("status"), status));
            }
            return cb.and(predicates.toArray(new Predicate[0]));
        };

        Page<Prescription> result = prescriptionRepository.findAll(spec,
                PageRequest.of(Math.max(page, 0), Math.min(Math.max(size, 1), 200),
                        Sort.by(Sort.Direction.DESC, "createdAt")));

        List<Long> ids = result.getContent().stream().map(Prescription::getId).toList();
        Map<Long, List<PrescriptionItem>> itemsByPrescription = ids.isEmpty()
                ? Map.<Long, List<PrescriptionItem>>of()
                : prescriptionItemRepository.findByPrescriptionIdInOrderByIdAsc(ids).stream()
                    .collect(Collectors.groupingBy(PrescriptionItem::getPrescriptionId,
                            LinkedHashMap::new, Collectors.toList()));

        return PageResponse.from(result,
                p -> toDto(p, itemsByPrescription.getOrDefault(p.getId(), List.of())));
    }

    @Transactional
    public PrescriptionDto update(Long id, UpdatePrescriptionRequest request) {
        Prescription prescription = require(id);
        assertReadable(prescription);
        if (prescription.getStatus() != PrescriptionStatus.DRAFT) {
            throw new ApiException(ErrorCode.IMMUTABLE_RECORD, HttpStatus.CONFLICT,
                    "Only draft prescriptions can be edited");
        }

        prescription.setNotes(request.notes());
        prescription = prescriptionRepository.save(prescription);

        prescriptionItemRepository.deleteByPrescriptionId(id);
        List<PrescriptionItem> items = saveItems(prescription, request.items());

        audit(ACTION_UPDATED, prescription, "Updated draft prescription " + prescription.getId());
        return toDto(prescription, items);
    }

    @Transactional
    public PrescriptionDto issue(Long id) {
        Prescription prescription = require(id);
        assertReadable(prescription);
        if (prescription.getStatus() != PrescriptionStatus.DRAFT) {
            throw ApiException.conflict("Only draft prescriptions can be issued");
        }

        prescription.setStatus(PrescriptionStatus.ISSUED);
        prescription.setIssuedAt(Instant.now());
        prescription = prescriptionRepository.save(prescription);

        audit(ACTION_ISSUED, prescription, "Issued prescription " + prescription.getId());
        return toDto(prescription,
                prescriptionItemRepository.findByPrescriptionIdOrderByIdAsc(id));
    }

    @Transactional
    public PrescriptionDto cancel(Long id, CancelPrescriptionRequest request) {
        Prescription prescription = require(id);
        assertReadable(prescription);
        if (prescription.getStatus() == PrescriptionStatus.CANCELLED) {
            throw ApiException.conflict("Prescription " + id + " is already cancelled");
        }
        if (prescription.getStatus() == PrescriptionStatus.DISPENSED
                || prescription.getStatus() == PrescriptionStatus.PARTIALLY_DISPENSED) {
            throw ApiException.conflict("Dispensing has already started; the prescription cannot be cancelled");
        }

        String reason = request.reason().trim();
        String existing = prescription.getNotes();
        prescription.setNotes((existing == null || existing.isBlank())
                ? "Cancellation reason: " + reason
                : existing + " | Cancellation reason: " + reason);
        prescription.setStatus(PrescriptionStatus.CANCELLED);
        prescription = prescriptionRepository.save(prescription);

        audit(ACTION_CANCELLED, prescription, "Cancelled prescription " + prescription.getId() + ": " + reason);
        return toDto(prescription,
                prescriptionItemRepository.findByPrescriptionIdOrderByIdAsc(id));
    }

    /** ISSUED and PARTIALLY_DISPENSED prescriptions for one branch, oldest first. */
    @Transactional(readOnly = true)
    public List<PrescriptionDto> pendingDispense(Long branchId) {
        SecurityUtils.assertBranchAccess(branchId);
        List<Prescription> rows = prescriptionRepository.findByBranchIdAndStatusInOrderByIssuedAtAsc(
                branchId, List.of(PrescriptionStatus.ISSUED, PrescriptionStatus.PARTIALLY_DISPENSED));
        if (rows.isEmpty()) return List.of();

        List<Long> ids = rows.stream().map(Prescription::getId).toList();
        Map<Long, List<PrescriptionItem>> itemsByPrescription =
                prescriptionItemRepository.findByPrescriptionIdInOrderByIdAsc(ids).stream()
                        .collect(Collectors.groupingBy(PrescriptionItem::getPrescriptionId,
                                LinkedHashMap::new, Collectors.toList()));
        return rows.stream()
                .map(p -> toDto(p, itemsByPrescription.getOrDefault(p.getId(), List.of())))
                .toList();
    }

    private List<PrescriptionItem> itemsFor(Long prescriptionId) {
        return prescriptionItemRepository.findByPrescriptionIdOrderByIdAsc(prescriptionId);
    }

    private Prescription require(Long id) {
        return prescriptionRepository.findById(id)
                .orElseThrow(() -> ApiException.notFound("Prescription " + id));
    }

    private void assertReadable(Prescription prescription) {
        SecurityUtils.assertBranchAccess(prescription.getBranchId());
        SecurityUtils.assertOrganizationAccess(prescription.getOrganizationId());
    }

    private List<PrescriptionItem> saveItems(Prescription prescription, List<PrescriptionItemInput> inputs) {
        List<PrescriptionItem> saved = new ArrayList<>();
        if (inputs == null) return saved;
        for (PrescriptionItemInput input : inputs) {
            PrescriptionItem item = new PrescriptionItem();
            item.setOrganizationId(prescription.getOrganizationId());
            item.setBranchId(prescription.getBranchId());
            item.setPrescriptionId(prescription.getId());
            item.setMedicineName(input.medicineName().trim());
            item.setDosage(input.dosage());
            item.setFrequency(input.frequency());
            item.setDurationDays(input.durationDays());
            item.setQuantity(input.quantity());
            item.setInstructions(input.instructions());
            saved.add(prescriptionItemRepository.save(item));
        }
        return saved;
    }

    private PrescriptionDto toDto(Prescription prescription, List<PrescriptionItem> items) {
        List<PrescriptionItemDto> itemDtos = items.stream()
                .map(i -> new PrescriptionItemDto(i.getId(), i.getMedicineName(), i.getDosage(),
                        i.getFrequency(), i.getDurationDays(), i.getQuantity(), i.getInstructions()))
                .toList();
        return new PrescriptionDto(
                prescription.getId(),
                prescription.getOrganizationId(),
                prescription.getBranchId(),
                prescription.getConsultationId(),
                prescription.getPatientId(),
                prescription.getDoctorId(),
                prescription.getStatus().name(),
                prescription.getIssuedAt(),
                prescription.getNotes(),
                itemDtos,
                prescription.getCreatedAt(),
                prescription.getUpdatedAt()
        );
    }

    private void audit(String action, Prescription prescription, String details) {
        UserPrincipal principal = SecurityUtils.currentPrincipal();
        auditService.record(new AuditService.AuditEntry(
                prescription.getOrganizationId(),
                prescription.getBranchId(),
                principal.getUserId(),
                principal.getEmail(),
                action,
                ENTITY_TYPE,
                String.valueOf(prescription.getId()),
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
