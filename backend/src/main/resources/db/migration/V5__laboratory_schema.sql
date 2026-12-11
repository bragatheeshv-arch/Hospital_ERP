-- V5: laboratory catalog, requests, per-test items and result attachments.
-- Branch-scoped rows reference organizations/branches (V1). Patient, doctor,
-- consultation and user references are indexed ids only: those lanes migrate
-- before or alongside this one and are never joined by foreign key here.

CREATE TABLE lab_tests (
    id BIGINT NOT NULL AUTO_INCREMENT,
    organization_id BIGINT NOT NULL,
    branch_id BIGINT NULL,
    code VARCHAR(40) NOT NULL,
    name VARCHAR(200) NOT NULL,
    category VARCHAR(80) NOT NULL,
    unit VARCHAR(40) NULL,
    reference_range VARCHAR(120) NULL,
    price DECIMAL(12,2) NOT NULL DEFAULT 0.00,
    active BIT(1) NOT NULL DEFAULT b'1',
    created_at DATETIME(6) NOT NULL,
    updated_at DATETIME(6) NOT NULL,
    PRIMARY KEY (id),
    UNIQUE KEY uk_lab_test_org_code (organization_id, code),
    KEY idx_lab_test_branch (branch_id),
    KEY idx_lab_test_category (category),
    CONSTRAINT fk_lab_test_org FOREIGN KEY (organization_id) REFERENCES organizations (id),
    CONSTRAINT fk_lab_test_branch FOREIGN KEY (branch_id) REFERENCES branches (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE lab_requests (
    id BIGINT NOT NULL AUTO_INCREMENT,
    organization_id BIGINT NOT NULL,
    branch_id BIGINT NOT NULL,
    patient_id BIGINT NOT NULL,
    doctor_id BIGINT NOT NULL,
    consultation_id BIGINT NULL,
    request_number VARCHAR(40) NOT NULL,
    status VARCHAR(40) NOT NULL,
    assigned_technician_id BIGINT NULL,
    requested_at DATETIME(6) NOT NULL,
    sample_collected_at DATETIME(6) NULL,
    completed_at DATETIME(6) NULL,
    verified_at DATETIME(6) NULL,
    verified_by BIGINT NULL,
    released_at DATETIME(6) NULL,
    released_by BIGINT NULL,
    notes VARCHAR(1000) NULL,
    created_at DATETIME(6) NOT NULL,
    updated_at DATETIME(6) NOT NULL,
    PRIMARY KEY (id),
    UNIQUE KEY uk_lab_request_org_number (organization_id, request_number),
    KEY idx_lab_request_branch_status (branch_id, status),
    KEY idx_lab_request_patient (patient_id),
    KEY idx_lab_request_doctor (doctor_id),
    KEY idx_lab_request_consultation (consultation_id),
    KEY idx_lab_request_technician (assigned_technician_id),
    KEY idx_lab_request_requested (requested_at),
    KEY idx_lab_request_org (organization_id),
    CONSTRAINT fk_lab_request_org FOREIGN KEY (organization_id) REFERENCES organizations (id),
    CONSTRAINT fk_lab_request_branch FOREIGN KEY (branch_id) REFERENCES branches (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE lab_request_items (
    id BIGINT NOT NULL AUTO_INCREMENT,
    lab_request_id BIGINT NOT NULL,
    lab_test_id BIGINT NOT NULL,
    status VARCHAR(40) NOT NULL,
    result_value VARCHAR(200) NULL,
    result_unit VARCHAR(40) NULL,
    reference_range VARCHAR(120) NULL,
    result_entered_by BIGINT NULL,
    result_entered_at DATETIME(6) NULL,
    flag VARCHAR(20) NULL,
    created_at DATETIME(6) NOT NULL,
    updated_at DATETIME(6) NOT NULL,
    PRIMARY KEY (id),
    UNIQUE KEY uk_lab_item_request_test (lab_request_id, lab_test_id),
    KEY idx_lab_item_request (lab_request_id),
    KEY idx_lab_item_test (lab_test_id),
    CONSTRAINT fk_lab_item_request FOREIGN KEY (lab_request_id) REFERENCES lab_requests (id) ON DELETE CASCADE,
    CONSTRAINT fk_lab_item_test FOREIGN KEY (lab_test_id) REFERENCES lab_tests (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE lab_result_attachments (
    id BIGINT NOT NULL AUTO_INCREMENT,
    lab_request_id BIGINT NOT NULL,
    document_id BIGINT NULL,
    file_name VARCHAR(250) NOT NULL,
    content_type VARCHAR(120) NULL,
    storage_key VARCHAR(300) NOT NULL,
    uploaded_by BIGINT NULL,
    uploaded_at DATETIME(6) NOT NULL,
    created_at DATETIME(6) NOT NULL,
    updated_at DATETIME(6) NOT NULL,
    PRIMARY KEY (id),
    KEY idx_lab_attachment_request (lab_request_id),
    KEY idx_lab_attachment_document (document_id),
    CONSTRAINT fk_lab_attachment_request FOREIGN KEY (lab_request_id) REFERENCES lab_requests (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
