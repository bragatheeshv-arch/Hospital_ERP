package com.medicalerp.document.dto;

import com.medicalerp.document.entity.Document;

import java.time.Instant;

/** Wire shapes for document management. Never expose the entity or storage path. */
public final class DocumentDtos {
    private DocumentDtos() {}

    public record DocumentDto(
            Long id,
            Long organizationId,
            Long branchId,
            Long uploadedBy,
            String originalFilename,
            String contentType,
            long sizeBytes,
            String sha256,
            String entityType,
            Long entityId,
            String category,
            Instant createdAt
    ) {
        public static DocumentDto from(Document document) {
            return new DocumentDto(
                    document.getId(),
                    document.getOrganizationId(),
                    document.getBranchId(),
                    document.getUploadedBy(),
                    document.getOriginalFilename(),
                    document.getContentType(),
                    document.getSizeBytes(),
                    document.getSha256(),
                    document.getEntityType(),
                    document.getEntityId(),
                    document.getCategory(),
                    document.getCreatedAt()
            );
        }
    }

    /** Internal transfer object for the download endpoint; never serialized as JSON. */
    public record DownloadedDocument(byte[] bytes, String filename, String contentType) {}
}
