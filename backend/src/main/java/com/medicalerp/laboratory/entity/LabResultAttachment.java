package com.medicalerp.laboratory.entity;

import com.medicalerp.common.persistence.BaseEntity;
import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.FetchType;
import jakarta.persistence.JoinColumn;
import jakarta.persistence.ManyToOne;
import jakarta.persistence.Table;

import java.time.Instant;

/**
 * Scan/lab-report attachment metadata. The binary lives in the documents
 * module; storage_key is the pointer, document_id is the cross-module link.
 */
@Entity
@Table(name = "lab_result_attachments")
public class LabResultAttachment extends BaseEntity {

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "lab_request_id", nullable = false)
    private LabRequest labRequest;

    // Read-only mirror of the FK column above so Spring Data derived queries can resolve "labRequestId".
    @Column(name = "lab_request_id", insertable = false, updatable = false)
    private Long labRequestId;

    @Column(name = "document_id")
    private Long documentId;

    @Column(name = "file_name", nullable = false, length = 250)
    private String fileName;

    @Column(name = "content_type", length = 120)
    private String contentType;

    @Column(name = "storage_key", nullable = false, length = 300)
    private String storageKey;

    @Column(name = "uploaded_by")
    private Long uploadedBy;

    @Column(name = "uploaded_at", nullable = false)
    private Instant uploadedAt;

    public LabRequest getLabRequest() { return labRequest; }
    public void setLabRequest(LabRequest labRequest) { this.labRequest = labRequest; }
    public Long getDocumentId() { return documentId; }
    public void setDocumentId(Long documentId) { this.documentId = documentId; }
    public String getFileName() { return fileName; }
    public void setFileName(String fileName) { this.fileName = fileName; }
    public String getContentType() { return contentType; }
    public void setContentType(String contentType) { this.contentType = contentType; }
    public String getStorageKey() { return storageKey; }
    public void setStorageKey(String storageKey) { this.storageKey = storageKey; }
    public Long getUploadedBy() { return uploadedBy; }
    public void setUploadedBy(Long uploadedBy) { this.uploadedBy = uploadedBy; }
    public Instant getUploadedAt() { return uploadedAt; }
    public void setUploadedAt(Instant uploadedAt) { this.uploadedAt = uploadedAt; }
}
