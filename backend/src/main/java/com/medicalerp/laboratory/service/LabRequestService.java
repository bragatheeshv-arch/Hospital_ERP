package com.medicalerp.laboratory.service;

import com.medicalerp.branch.entity.Branch;
import com.medicalerp.branch.repository.BranchRepository;
import com.medicalerp.common.audit.AuditActions;
import com.medicalerp.common.audit.AuditService;
import com.medicalerp.common.correlation.CorrelationIdFilter;
import com.medicalerp.common.exception.ApiException;
import com.medicalerp.common.exception.ErrorCode;
import com.medicalerp.common.response.PageResponse;
import com.medicalerp.laboratory.dto.LabDtos;
import com.medicalerp.laboratory.entity.LabItemFlag;
import com.medicalerp.laboratory.entity.LabRequest;
import com.medicalerp.laboratory.entity.LabRequestItem;
import com.medicalerp.laboratory.entity.LabResultAttachment;
import com.medicalerp.laboratory.entity.LabStatus;
import com.medicalerp.laboratory.entity.LabTest;
import com.medicalerp.laboratory.repository.LabRequestItemRepository;
import com.medicalerp.laboratory.repository.LabRequestRepository;
import com.medicalerp.laboratory.repository.LabResultAttachmentRepository;
import com.medicalerp.laboratory.repository.LabTestRepository;
import com.medicalerp.organization.entity.Organization;
import com.medicalerp.role.entity.Permissions;
import com.medicalerp.role.entity.RoleCodes;
import com.medicalerp.security.SecurityUtils;
import com.medicalerp.security.UserPrincipal;
import com.medicalerp.user.entity.User;
import com.medicalerp.user.repository.UserBranchAssignmentRepository;
import com.medicalerp.user.repository.UserRepository;
import jakarta.persistence.criteria.Predicate;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Sort;
import org.springframework.data.jpa.domain.Specification;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.DateTimeException;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.stream.Collectors;

/**
 * Laboratory order lifecycle. Every branch-scoped entry point validates the
 * caller against the request's branch first; technicians are additionally
 * restricted to the request assigned to them.
 */
@Service
public class LabRequestService {

    private static final int MAX_PAGE_SIZE = 100;
    private static final int REQUEST_NUMBER_ATTEMPTS = 50;
    private static final int NOTES_MAX_LENGTH = 1000;

    private final LabRequestRepository labRequestRepository;
    private final LabRequestItemRepository labRequestItemRepository;
    private final LabResultAttachmentRepository labResultAttachmentRepository;
    private final LabTestRepository labTestRepository;
    private final BranchRepository branchRepository;
    private final UserRepository userRepository;
    private final UserBranchAssignmentRepository userBranchAssignmentRepository;
    private final AuditService auditService;

    public LabRequestService(LabRequestRepository labRequestRepository,
                             LabRequestItemRepository labRequestItemRepository,
                             LabResultAttachmentRepository labResultAttachmentRepository,
                             LabTestRepository labTestRepository,
                             BranchRepository branchRepository,
                             UserRepository userRepository,
                             UserBranchAssignmentRepository userBranchAssignmentRepository,
                             AuditService auditService) {
        this.labRequestRepository = labRequestRepository;
        this.labRequestItemRepository = labRequestItemRepository;
        this.labResultAttachmentRepository = labResultAttachmentRepository;
        this.labTestRepository = labTestRepository;
        this.branchRepository = branchRepository;
        this.userRepository = userRepository;
        this.userBranchAssignmentRepository = userBranchAssignmentRepository;
        this.auditService = auditService;
    }

    @Transactional
    public LabDtos.LabRequestDto create(LabDtos.LabRequestCreateRequest dto) {
        SecurityUtils.assertBranchAccess(dto.branchId());

        // Row lock serializes request-number allocation for this branch.
        Branch branch = labRequestRepository.lockBranch(dto.branchId())
                .orElseThrow(() -> ApiException.notFound("Branch"));
        Organization organization = branch.getOrganization();

        List<Long> testIds = dto.testIds().stream()
                .filter(Objects::nonNull)
                .distinct()
                .toList();
        if (testIds.isEmpty()) {
            throw ApiException.badRequest("At least one lab test is required");
        }

        List<LabTest> tests = labTestRepository.findAllById(testIds);
        if (tests.size() != testIds.size()) {
            throw ApiException.notFound("Lab test");
        }
        for (LabTest test : tests) {
            if (!test.getOrganization().getId().equals(organization.getId())) {
                throw ApiException.badRequest("Lab test " + test.getCode() + " belongs to another organization");
            }
            if (!test.isActive()) {
                throw ApiException.conflict("Lab test " + test.getCode() + " is inactive");
            }
            if (test.getBranch() != null && !test.getBranch().getId().equals(branch.getId())) {
                throw ApiException.badRequest("Lab test " + test.getCode() + " is not available at this branch");
            }
        }

        LabRequest request = new LabRequest();
        request.setOrganization(organization);
        request.setBranch(branch);
        request.setPatientId(dto.patientId());
        request.setDoctorId(dto.doctorId());
        request.setConsultationId(dto.consultationId());
        request.setRequestNumber(nextRequestNumber(organization.getId(), branch));
        request.setStatus(LabStatus.REQUESTED);
        request.setRequestedAt(Instant.now());
        request.setNotes(truncate(dto.notes()));
        request = labRequestRepository.saveAndFlush(request);

        List<LabRequestItem> items = new ArrayList<>();
        for (LabTest test : tests) {
            LabRequestItem item = new LabRequestItem();
            item.setLabRequest(request);
            item.setLabTest(test);
            item.setStatus(LabStatus.REQUESTED);
            item.setReferenceRange(test.getReferenceRange());
            items.add(item);
        }
        labRequestItemRepository.saveAll(items);

        audit(organization.getId(), branch.getId(), AuditActions.LAB_REQUEST_CREATED, "LabRequest",
                String.valueOf(request.getId()),
                "number=" + request.getRequestNumber() + ", tests=" + tests.size());
        return toDto(request);
    }

    @Transactional(readOnly = true)
    public PageResponse<LabDtos.LabRequestSummaryDto> list(Long branchId, LabStatus status, Long patientId,
                                                           Long doctorId, Long technicianId,
                                                           LocalDate from, LocalDate to,
                                                           int page, int size) {
        UserPrincipal principal = SecurityUtils.currentPrincipal();
        Long organizationId = principal.getOrganizationId();
        if (branchId != null) {
            SecurityUtils.assertBranchAccess(branchId);
        }
        boolean superAdmin = principal.getRoleCodes().contains(RoleCodes.SUPER_ADMIN);
        Set<Long> accessibleBranchIds = principal.getBranchIds();

        Specification<LabRequest> specification = (root, query, cb) -> {
            List<Predicate> predicates = new ArrayList<>();
            predicates.add(cb.equal(root.get("organization").get("id"), organizationId));

            if (branchId != null) {
                predicates.add(cb.equal(root.get("branch").get("id"), branchId));
            } else if (!superAdmin) {
                if (accessibleBranchIds.isEmpty()) {
                    return cb.disjunction();
                }
                predicates.add(root.get("branch").get("id").in(accessibleBranchIds));
            }
            if (status != null) {
                predicates.add(cb.equal(root.get("status"), status));
            }
            if (patientId != null) {
                predicates.add(cb.equal(root.get("patientId"), patientId));
            }
            if (doctorId != null) {
                predicates.add(cb.equal(root.get("doctorId"), doctorId));
            }
            if (technicianId != null) {
                predicates.add(cb.equal(root.get("assignedTechnicianId"), technicianId));
            }
            if (from != null) {
                predicates.add(cb.greaterThanOrEqualTo(root.get("requestedAt"),
                        from.atStartOfDay(ZoneOffset.UTC).toInstant()));
            }
            if (to != null) {
                predicates.add(cb.lessThan(root.get("requestedAt"),
                        to.plusDays(1).atStartOfDay(ZoneOffset.UTC).toInstant()));
            }
            return cb.and(predicates.toArray(new Predicate[0]));
        };

        Page<LabRequest> result = labRequestRepository.findAll(specification,
                PageRequest.of(normalizePage(page), normalizeSize(size),
                        Sort.by(Sort.Order.desc("requestedAt"), Sort.Order.desc("id"))));
        return PageResponse.from(result, this::toSummary);
    }

    @Transactional(readOnly = true)
    public LabDtos.LabRequestDto get(Long id) {
        return toDto(load(id));
    }

    @Transactional
    public LabDtos.LabRequestDto collectSample(Long id) {
        LabRequest request = load(id);
        assertTechnicianScope(request);
        if (request.getStatus() != LabStatus.REQUESTED) {
            throw invalidTransition(request.getStatus(), LabStatus.SAMPLE_COLLECTED);
        }
        request.setStatus(LabStatus.SAMPLE_COLLECTED);
        request.setSampleCollectedAt(Instant.now());
        auditRequest(request, "LAB_SAMPLE_COLLECTED", "sample collected");
        return toDto(request);
    }

    @Transactional
    public LabDtos.LabRequestDto assign(Long id, LabDtos.AssignTechnicianRequest dto) {
        LabRequest request = load(id);
        if (request.getStatus().isTerminal()) {
            throw ApiException.badRequest("Lab request is " + request.getStatus() + " and cannot be assigned");
        }

        User technician = userRepository.findById(dto.technicianId())
                .orElseThrow(() -> ApiException.notFound("User"));
        Long organizationId = request.getOrganization().getId();
        Long branchId = request.getBranch().getId();

        if (!technician.getOrganization().getId().equals(organizationId)) {
            throw ApiException.badRequest("Technician does not belong to this organization");
        }
        if (!technician.isEnabled()) {
            throw ApiException.badRequest("Technician account is disabled");
        }
        boolean branchMember = (technician.getHomeBranch() != null
                && technician.getHomeBranch().getId().equals(branchId))
                || userBranchAssignmentRepository.existsByUserIdAndBranchId(technician.getId(), branchId);
        if (!branchMember) {
            throw ApiException.badRequest("Technician is not assigned to this branch");
        }

        UserPrincipal principal = SecurityUtils.currentPrincipal();
        if (isTechnicianOnly(principal)) {
            if (!technician.getId().equals(principal.getUserId())) {
                throw ApiException.denied("Technicians can only claim requests for themselves");
            }
            Long current = request.getAssignedTechnicianId();
            if (current != null && !current.equals(principal.getUserId())) {
                throw ApiException.denied("Lab request is already assigned to another technician");
            }
        }

        request.setAssignedTechnicianId(technician.getId());
        auditRequest(request, "LAB_REQUEST_ASSIGNED", "technicianId=" + technician.getId());
        return toDto(request);
    }

    @Transactional
    public LabDtos.LabRequestDto enterResults(Long id, LabDtos.LabResultsRequest dto) {
        LabRequest request = load(id);
        assertTechnicianScope(request);

        if (request.getStatus().isReported()) {
            throw new ApiException(ErrorCode.IMMUTABLE_RECORD, HttpStatus.CONFLICT,
                    "Lab results cannot be changed after the request is " + request.getStatus());
        }
        if (!request.getStatus().canEnterResults()) {
            throw invalidTransition(request.getStatus(), LabStatus.PROCESSING);
        }

        Map<Long, LabRequestItem> itemsById = labRequestItemRepository
                .findByLabRequestIdOrderByIdAsc(id)
                .stream()
                .collect(Collectors.toMap(LabRequestItem::getId, item -> item));

        Long userId = SecurityUtils.currentUserId();
        Instant now = Instant.now();
        List<LabRequestItem> updated = new ArrayList<>();

        for (LabDtos.LabResultLineRequest line : dto.items()) {
            LabRequestItem item = itemsById.get(line.itemId());
            if (item == null) {
                throw ApiException.badRequest("Lab item " + line.itemId() + " does not belong to this request");
            }
            item.setResultValue(line.resultValue().trim());
            item.setResultUnit(trimToNull(line.resultUnit()));
            if (line.referenceRange() != null && !line.referenceRange().isBlank()) {
                item.setReferenceRange(line.referenceRange().trim());
            }
            item.setFlag(line.flag());
            item.setResultEnteredBy(userId);
            item.setResultEnteredAt(now);
            item.setStatus(LabStatus.COMPLETED);
            updated.add(item);
        }
        labRequestItemRepository.saveAll(updated);

        if (request.getStatus() == LabStatus.SAMPLE_COLLECTED) {
            request.setStatus(LabStatus.PROCESSING);
        }
        auditRequest(request, AuditActions.LAB_RESULT_ENTERED,
                "items=" + updated.size() + ", enteredBy=" + userId);
        return toDto(request);
    }

    @Transactional
    public LabDtos.LabRequestDto complete(Long id) {
        LabRequest request = load(id);
        assertTechnicianScope(request);

        if (request.getStatus() != LabStatus.PROCESSING) {
            throw invalidTransition(request.getStatus(), LabStatus.COMPLETED);
        }
        List<LabRequestItem> items = labRequestItemRepository.findByLabRequestIdOrderByIdAsc(id);
        if (items.isEmpty()) {
            throw ApiException.badRequest("Lab request has no test items");
        }
        long missing = items.stream()
                .filter(item -> item.getResultValue() == null || item.getResultValue().isBlank())
                .count();
        if (missing > 0) {
            throw ApiException.badRequest(missing + " lab item(s) still have no result");
        }

        request.setStatus(LabStatus.COMPLETED);
        request.setCompletedAt(Instant.now());
        auditRequest(request, "LAB_REQUEST_COMPLETED", "items=" + items.size());
        return toDto(request);
    }

    @Transactional
    public LabDtos.LabRequestDto verify(Long id) {
        requirePermission(Permissions.LAB_VERIFY, "LAB_VERIFY");
        LabRequest request = load(id);
        if (request.getStatus() != LabStatus.COMPLETED) {
            throw invalidTransition(request.getStatus(), LabStatus.VERIFIED);
        }
        request.setStatus(LabStatus.VERIFIED);
        request.setVerifiedAt(Instant.now());
        request.setVerifiedBy(SecurityUtils.currentUserId());
        auditRequest(request, AuditActions.LAB_RESULT_VERIFIED,
                "verifiedBy=" + request.getVerifiedBy());
        return toDto(request);
    }

    @Transactional
    public LabDtos.LabRequestDto release(Long id) {
        requirePermission(Permissions.LAB_RELEASE, "LAB_RELEASE");
        LabRequest request = load(id);
        if (request.getStatus() != LabStatus.VERIFIED) {
            throw invalidTransition(request.getStatus(), LabStatus.RELEASED);
        }
        request.setStatus(LabStatus.RELEASED);
        request.setReleasedAt(Instant.now());
        request.setReleasedBy(SecurityUtils.currentUserId());
        auditRequest(request, AuditActions.LAB_REPORT_RELEASED,
                "releasedBy=" + request.getReleasedBy());
        return toDto(request);
    }

    @Transactional
    public LabDtos.LabRequestDto cancel(Long id, LabDtos.CancelLabRequestRequest dto) {
        LabRequest request = load(id);
        assertTechnicianScope(request);
        if (request.getStatus().isTerminal()) {
            throw invalidTransition(request.getStatus(), LabStatus.CANCELLED);
        }

        request.setStatus(LabStatus.CANCELLED);
        request.setNotes(appendCancellation(request.getNotes(), dto.reason()));

        List<LabRequestItem> items = labRequestItemRepository.findByLabRequestIdOrderByIdAsc(id);
        for (LabRequestItem item : items) {
            item.setStatus(LabStatus.CANCELLED);
        }
        labRequestItemRepository.saveAll(items);

        auditRequest(request, "LAB_REQUEST_CANCELLED", "reason=" + truncate(dto.reason()));
        return toDto(request);
    }

    @Transactional(readOnly = true)
    public List<LabDtos.LabRequestSummaryDto> patientHistory(Long patientId) {
        UserPrincipal principal = SecurityUtils.currentPrincipal();
        Set<Long> branchIds = new LinkedHashSet<>(principal.getBranchIds());
        if (principal.getRoleCodes().contains(RoleCodes.SUPER_ADMIN)) {
            branchRepository.findByOrganizationIdOrderByNameAsc(principal.getOrganizationId())
                    .forEach(branch -> branchIds.add(branch.getId()));
        }
        if (branchIds.isEmpty()) {
            return List.of();
        }
        return labRequestRepository.findPatientHistory(
                        patientId,
                        List.of(LabStatus.VERIFIED, LabStatus.RELEASED),
                        branchIds)
                .stream()
                .map(this::toSummary)
                .toList();
    }

    // ---- internals -------------------------------------------------------

    private LabRequest load(Long id) {
        LabRequest request = labRequestRepository.findById(id)
                .orElseThrow(() -> ApiException.notFound("Lab request"));
        SecurityUtils.assertOrganizationAccess(request.getOrganization().getId());
        SecurityUtils.assertBranchAccess(request.getBranch().getId());
        return request;
    }

    private String nextRequestNumber(Long organizationId, Branch branch) {
        ZoneId zone;
        try {
            zone = ZoneId.of(branch.getTimezone());
        } catch (DateTimeException ex) {
            zone = ZoneOffset.UTC;
        }
        String prefix = "LAB-" + branch.getCode() + "-"
                + LocalDate.now(zone).format(DateTimeFormatter.BASIC_ISO_DATE) + "-";
        long next = labRequestRepository.countByBranchIdAndRequestNumberStartingWith(branch.getId(), prefix) + 1;

        for (int attempt = 0; attempt < REQUEST_NUMBER_ATTEMPTS; attempt++) {
            String candidate = prefix + String.format(Locale.ROOT, "%04d", next + attempt);
            if (!labRequestRepository.existsByOrganizationIdAndRequestNumber(organizationId, candidate)) {
                return candidate;
            }
        }
        throw ApiException.conflict("Unable to allocate a lab request number, please retry");
    }

    private boolean isTechnicianOnly(UserPrincipal principal) {
        return principal.getRoleCodes().contains(RoleCodes.LAB_TECHNICIAN)
                && !principal.getRoleCodes().contains(RoleCodes.LAB_MANAGER)
                && !principal.hasPermission(Permissions.LAB_VERIFY);
    }

    private void assertTechnicianScope(LabRequest request) {
        UserPrincipal principal = SecurityUtils.currentPrincipal();
        if (!isTechnicianOnly(principal)) {
            return;
        }
        Long assigned = request.getAssignedTechnicianId();
        if (assigned == null) {
            throw ApiException.denied("Lab request must be claimed via /assign before it can be processed");
        }
        if (!assigned.equals(principal.getUserId())) {
            throw ApiException.denied("Lab request is assigned to another technician");
        }
    }

    private void requirePermission(String permission, String label) {
        if (!SecurityUtils.currentPrincipal().hasPermission(permission)) {
            throw ApiException.denied(label + " permission is required");
        }
    }

    private ApiException invalidTransition(LabStatus from, LabStatus to) {
        return ApiException.badRequest("Invalid lab status transition " + from + " -> " + to);
    }

    private LabDtos.LabRequestDto toDto(LabRequest request) {
        List<LabDtos.LabRequestItemDto> items = labRequestItemRepository
                .findByLabRequestIdOrderByIdAsc(request.getId())
                .stream()
                .map(item -> new LabDtos.LabRequestItemDto(
                        item.getId(),
                        item.getLabTest().getId(),
                        item.getLabTest().getCode(),
                        item.getLabTest().getName(),
                        item.getStatus(),
                        item.getResultValue(),
                        item.getResultUnit(),
                        item.getReferenceRange(),
                        item.getResultEnteredBy(),
                        item.getResultEnteredAt(),
                        item.getFlag()))
                .toList();

        List<LabDtos.LabResultAttachmentDto> attachments = labResultAttachmentRepository
                .findByLabRequestIdOrderByUploadedAtDesc(request.getId())
                .stream()
                .map(attachment -> toAttachmentDto(attachment))
                .toList();

        return new LabDtos.LabRequestDto(
                request.getId(),
                request.getOrganization().getId(),
                request.getBranch().getId(),
                request.getPatientId(),
                request.getDoctorId(),
                request.getConsultationId(),
                request.getRequestNumber(),
                request.getStatus(),
                request.getAssignedTechnicianId(),
                request.getRequestedAt(),
                request.getSampleCollectedAt(),
                request.getCompletedAt(),
                request.getVerifiedAt(),
                request.getVerifiedBy(),
                request.getReleasedAt(),
                request.getReleasedBy(),
                request.getNotes(),
                request.getCreatedAt(),
                request.getUpdatedAt(),
                items,
                attachments);
    }

    private LabDtos.LabResultAttachmentDto toAttachmentDto(LabResultAttachment attachment) {
        return new LabDtos.LabResultAttachmentDto(
                attachment.getId(),
                attachment.getLabRequest().getId(),
                attachment.getDocumentId(),
                attachment.getFileName(),
                attachment.getContentType(),
                attachment.getStorageKey(),
                attachment.getUploadedBy(),
                attachment.getUploadedAt());
    }

    private LabDtos.LabRequestSummaryDto toSummary(LabRequest request) {
        return new LabDtos.LabRequestSummaryDto(
                request.getId(),
                request.getOrganization().getId(),
                request.getBranch().getId(),
                request.getPatientId(),
                request.getDoctorId(),
                request.getConsultationId(),
                request.getRequestNumber(),
                request.getStatus(),
                request.getAssignedTechnicianId(),
                request.getRequestedAt(),
                request.getSampleCollectedAt(),
                request.getCompletedAt(),
                request.getVerifiedAt(),
                request.getReleasedAt(),
                request.getNotes());
    }

    private void auditRequest(LabRequest request, String action, String details) {
        audit(request.getOrganization().getId(), request.getBranch().getId(), action,
                "LabRequest", String.valueOf(request.getId()), details);
    }

    private void audit(Long organizationId, Long branchId, String action, String entityType,
                       String entityId, String details) {
        UserPrincipal principal = SecurityUtils.currentPrincipal();
        auditService.record(new AuditService.AuditEntry(
                organizationId,
                branchId,
                principal.getUserId(),
                principal.getEmail(),
                action,
                entityType,
                entityId,
                details,
                CorrelationIdFilter.current(),
                null));
    }

    private String appendCancellation(String notes, String reason) {
        String entry = "Cancelled: " + reason.trim();
        String combined = notes == null || notes.isBlank() ? entry : notes.trim() + "\n" + entry;
        return truncate(combined);
    }

    private String truncate(String value) {
        if (value == null) {
            return null;
        }
        String trimmed = value.trim();
        if (trimmed.isEmpty()) {
            return null;
        }
        return trimmed.length() <= NOTES_MAX_LENGTH ? trimmed : trimmed.substring(0, NOTES_MAX_LENGTH);
    }

    private String trimToNull(String value) {
        if (value == null) {
            return null;
        }
        String trimmed = value.trim();
        return trimmed.isEmpty() ? null : trimmed;
    }

    private int normalizePage(int page) {
        return Math.max(page, 0);
    }

    private int normalizeSize(int size) {
        if (size <= 0) {
            return 20;
        }
        return Math.min(size, MAX_PAGE_SIZE);
    }
}
