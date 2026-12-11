-- V9: platform schema — notifications and document metadata.
-- Both tables reference only V1 tables (organizations, branches, users).
-- Documents store metadata only; bytes live under app.documents.storage-root
-- and are reachable exclusively through the authorized download endpoint.

CREATE TABLE notifications (
    id BIGINT NOT NULL AUTO_INCREMENT,
    organization_id BIGINT NOT NULL,
    branch_id BIGINT NULL,
    recipient_user_id BIGINT NOT NULL,
    type VARCHAR(60) NOT NULL,
    title VARCHAR(200) NOT NULL,
    message VARCHAR(1000) NOT NULL,
    entity_type VARCHAR(60) NULL,
    entity_id BIGINT NULL,
    read_at DATETIME(6) NULL,
    created_at DATETIME(6) NOT NULL,
    updated_at DATETIME(6) NOT NULL,
    PRIMARY KEY (id),
    KEY idx_notification_recipient_read (recipient_user_id, read_at),
    KEY idx_notification_recipient_created (recipient_user_id, created_at),
    KEY idx_notification_org (organization_id),
    KEY idx_notification_branch (branch_id),
    KEY idx_notification_entity (entity_type, entity_id),
    CONSTRAINT fk_notification_org FOREIGN KEY (organization_id) REFERENCES organizations (id),
    CONSTRAINT fk_notification_branch FOREIGN KEY (branch_id) REFERENCES branches (id),
    CONSTRAINT fk_notification_recipient FOREIGN KEY (recipient_user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE documents (
    id BIGINT NOT NULL AUTO_INCREMENT,
    organization_id BIGINT NOT NULL,
    branch_id BIGINT NULL,
    uploaded_by BIGINT NOT NULL,
    original_filename VARCHAR(255) NOT NULL,
    storage_key VARCHAR(300) NOT NULL,
    content_type VARCHAR(120) NOT NULL,
    size_bytes BIGINT NOT NULL,
    sha256 VARCHAR(64) NOT NULL,
    entity_type VARCHAR(60) NOT NULL,
    entity_id BIGINT NULL,
    category VARCHAR(60) NOT NULL,
    deleted_at DATETIME(6) NULL,
    created_at DATETIME(6) NOT NULL,
    updated_at DATETIME(6) NOT NULL,
    PRIMARY KEY (id),
    UNIQUE KEY uk_document_storage_key (storage_key),
    KEY idx_document_org (organization_id),
    KEY idx_document_branch (branch_id),
    KEY idx_document_entity (entity_type, entity_id),
    KEY idx_document_uploader (uploaded_by),
    KEY idx_document_deleted (deleted_at),
    CONSTRAINT fk_document_org FOREIGN KEY (organization_id) REFERENCES organizations (id),
    CONSTRAINT fk_document_branch FOREIGN KEY (branch_id) REFERENCES branches (id),
    CONSTRAINT fk_document_uploader FOREIGN KEY (uploaded_by) REFERENCES users (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
