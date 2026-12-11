package com.medicalerp.document.service;

import com.medicalerp.common.audit.AuditActions;
import com.medicalerp.common.audit.AuditService;
import com.medicalerp.common.correlation.CorrelationIdFilter;
import com.medicalerp.common.exception.ApiException;
import com.medicalerp.common.exception.ErrorCode;
import com.medicalerp.common.response.PageResponse;
import com.medicalerp.document.dto.DocumentDtos;
import com.medicalerp.document.entity.Document;
import com.medicalerp.document.repository.DocumentRepository;
import com.medicalerp.role.entity.Permissions;
import com.medicalerp.security.SecurityUtils;
import com.medicalerp.security.UserPrincipal;
import jakarta.persistence.criteria.Predicate;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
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
import org.springframework.web.multipart.MultipartFile;

import java.io.IOException;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.Instant;
import java.util.ArrayList;
import java.util.HexFormat;
import java.util.List;

/**
 * Document lifecycle. Permission checks are duplicated here (in addition to the
 * controller's @PreAuthorize) so the same rules hold for any non-HTTP caller,
 * and tenant + branch isolation is always enforced from the authenticated
 * principal rather than from request parameters.
 */
@Service
public class DocumentService {

    private static final Logger log = LoggerFactory.getLogger(DocumentService.class);
    private static final int MAX_PAGE_SIZE = 100;

    private final DocumentRepository documentRepository;
    private final DocumentStorageService storageService;
    private final AuditService auditService;

    public DocumentService(DocumentRepository documentRepository,
                           DocumentStorageService storageService,
                           AuditService auditService) {
        this.documentRepository = documentRepository;
        this.storageService = storageService;
        this.auditService = auditService;
    }

    @Transactional
    public DocumentDtos.DocumentDto upload(MultipartFile file, String entityType, Long entityId,
                                           String category, Long branchId) {
        requirePermission(Permissions.DOCUMENT_WRITE);
        if (file == null || file.isEmpty()) {
            throw ApiException.badRequest("Uploaded file is empty");
        }
        if (entityType == null || entityType.isBlank()) {
            throw ApiException.badRequest("entityType is required");
        }
        if (category == null || category.isBlank()) {
            throw ApiException.badRequest("category is required");
        }
        String normalizedEntityType = entityType.strip();
        String normalizedCategory = category.strip();
        if (normalizedEntityType.length() > 60) {
            throw ApiException.badRequest("entityType must be at most 60 characters");
        }
        if (normalizedCategory.length() > 60) {
            throw ApiException.badRequest("category must be at most 60 characters");
        }
        if (branchId != null) {
            SecurityUtils.assertBranchAccess(branchId);
        }

        String originalFilename = sanitizeFilename(file.getOriginalFilename());
        byte[] content;
        try {
            content = file.getBytes();
        } catch (IOException ex) {
            throw new ApiException(ErrorCode.INTERNAL_ERROR, HttpStatus.INTERNAL_SERVER_ERROR,
                    "Unable to read uploaded file");
        }

        DocumentStorageService.StoredDocument stored =
                storageService.store(content, originalFilename, file.getContentType());

        Document document = new Document();
        document.setOrganizationId(SecurityUtils.currentOrgId());
        document.setBranchId(branchId);
        document.setUploadedBy(SecurityUtils.currentUserId());
        document.setOriginalFilename(originalFilename);
        document.setStorageKey(stored.storageKey());
        document.setContentType(stored.contentType());
        document.setSizeBytes(stored.sizeBytes());
        document.setSha256(stored.sha256());
        document.setEntityType(normalizedEntityType);
        document.setEntityId(entityId);
        document.setCategory(normalizedCategory);
        try {
            documentRepository.saveAndFlush(document);
        } catch (RuntimeException ex) {
            // The write reached disk but metadata did not persist: remove the orphan
            // so a failed upload never leaves an unreachable file behind.
            try {
                storageService.delete(stored.storageKey());
            } catch (RuntimeException cleanupFailure) {
                log.warn("Failed to remove orphaned document bytes for key {}", stored.storageKey(), cleanupFailure);
            }
            throw ex;
        }

        audit(AuditActions.DOCUMENT_UPLOADED, document, "filename=" + originalFilename
                + ", category=" + normalizedCategory
                + ", entityType=" + normalizedEntityType
                + ", entityId=" + entityId
                + ", sizeBytes=" + stored.sizeBytes()
                + ", sha256=" + stored.sha256());

        return DocumentDtos.DocumentDto.from(document);
    }

    @Transactional(readOnly = true)
    public DocumentDtos.DownloadedDocument download(Long documentId) {
        requirePermission(Permissions.DOCUMENT_READ);

        Document document = documentRepository.findByIdAndDeletedAtIsNull(documentId)
                .orElseThrow(() -> ApiException.notFound("Document"));
        assertDocumentAccess(document);

        byte[] content = storageService.read(document.getStorageKey());
        String actualSha256 = sha256Hex(content);
        if (!actualSha256.equalsIgnoreCase(document.getSha256())) {
            log.error("Document {} failed SHA-256 integrity verification", document.getId());
            throw ApiException.conflict("Stored document failed integrity verification");
        }

        audit(AuditActions.DOCUMENT_DOWNLOADED, document,
                "filename=" + document.getOriginalFilename() + ", sizeBytes=" + document.getSizeBytes());
        return new DocumentDtos.DownloadedDocument(content, document.getOriginalFilename(), document.getContentType());
    }

    @Transactional(readOnly = true)
    public PageResponse<DocumentDtos.DocumentDto> list(String entityType, Long entityId, Long branchId,
                                                       int page, int size) {
        if (branchId != null) {
            SecurityUtils.assertBranchAccess(branchId);
        }
        Long organizationId = SecurityUtils.currentOrgId();

        Specification<Document> specification = (root, query, criteriaBuilder) -> {
            List<Predicate> predicates = new ArrayList<>();
            predicates.add(criteriaBuilder.equal(root.get("organizationId"), organizationId));
            predicates.add(criteriaBuilder.isNull(root.get("deletedAt")));
            if (entityType != null && !entityType.isBlank()) {
                predicates.add(criteriaBuilder.equal(root.get("entityType"), entityType.strip()));
            }
            if (entityId != null) {
                predicates.add(criteriaBuilder.equal(root.get("entityId"), entityId));
            }
            if (branchId != null) {
                predicates.add(criteriaBuilder.equal(root.get("branchId"), branchId));
            }
            return criteriaBuilder.and(predicates.toArray(Predicate[]::new));
        };

        PageRequest pageable = PageRequest.of(
                Math.max(page, 0),
                Math.min(Math.max(size, 1), MAX_PAGE_SIZE),
                Sort.by(Sort.Direction.DESC, "createdAt"));
        Page<Document> result = documentRepository.findAll(specification, pageable);
        return PageResponse.from(result, DocumentDtos.DocumentDto::from);
    }

    /**
     * Soft delete only: the metadata row survives with deleted_at set and the
     * stored bytes are retained. Financial/clinical history is never destroyed.
     */
    @Transactional
    public void softDelete(Long documentId) {
        requirePermission(Permissions.DOCUMENT_WRITE);

        Document document = documentRepository.findByIdAndDeletedAtIsNull(documentId)
                .orElseThrow(() -> ApiException.notFound("Document"));
        assertDocumentAccess(document);

        document.setDeletedAt(Instant.now());
        documentRepository.save(document);
        audit(AuditActions.DOCUMENT_DELETED, document, "filename=" + document.getOriginalFilename());
    }

    private static void requirePermission(String permission) {
        UserPrincipal principal = SecurityUtils.currentPrincipal();
        if (!principal.hasPermission(permission)) {
            throw ApiException.denied("Missing permission " + permission);
        }
    }

    private static void assertDocumentAccess(Document document) {
        SecurityUtils.assertOrganizationAccess(document.getOrganizationId());
        if (document.getBranchId() != null) {
            SecurityUtils.assertBranchAccess(document.getBranchId());
        }
    }

    private static String sanitizeFilename(String originalFilename) {
        if (originalFilename == null || originalFilename.isBlank()) {
            throw ApiException.badRequest("Filename is required");
        }
        if (originalFilename.contains("/") || originalFilename.contains("\\")) {
            throw ApiException.badRequest("Filename must not contain path separators");
        }
        String cleaned = originalFilename.replaceAll("[\\p{Cntrl}]", "").strip();
        if (cleaned.isBlank() || cleaned.equals(".") || cleaned.equals("..") || cleaned.contains("..")) {
            throw ApiException.badRequest("Invalid filename");
        }
        return cleaned.length() > 255 ? cleaned.substring(0, 255) : cleaned;
    }

    private static String sha256Hex(byte[] content) {
        try {
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(content));
        } catch (NoSuchAlgorithmException ex) {
            throw new IllegalStateException("SHA-256 digest unavailable", ex);
        }
    }

    private void audit(String action, Document document, String details) {
        UserPrincipal principal = SecurityUtils.currentPrincipal();
        auditService.record(new AuditService.AuditEntry(
                principal.getOrganizationId(),
                document.getBranchId(),
                principal.getUserId(),
                principal.getEmail(),
                action,
                "document",
                String.valueOf(document.getId()),
                details,
                CorrelationIdFilter.current(),
                clientIp()
        ));
    }

    private static String clientIp() {
        RequestAttributes attributes = RequestContextHolder.getRequestAttributes();
        if (attributes instanceof ServletRequestAttributes servletAttributes) {
            return servletAttributes.getRequest().getRemoteAddr();
        }
        return null;
    }
}
