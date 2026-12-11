-- V4: consultations, diagnoses, prescriptions and prescription items.
-- patient_id / doctor_id / appointment_id are intentionally plain indexed BIGINT
-- columns: V3 tables are created by a different lane and are not a DDL
-- dependency of this migration.

CREATE TABLE consultations (
    id BIGINT NOT NULL AUTO_INCREMENT,
    organization_id BIGINT NOT NULL,
    branch_id BIGINT NOT NULL,
    patient_id BIGINT NOT NULL,
    doctor_id BIGINT NOT NULL,
    appointment_id BIGINT NULL,
    status VARCHAR(30) NOT NULL DEFAULT 'DRAFT',
    symptoms VARCHAR(2000) NULL,
    clinical_notes VARCHAR(4000) NULL,
    diagnosis_summary VARCHAR(2000) NULL,
    follow_up_date DATE NULL,
    finalized_at DATETIME(6) NULL,
    finalized_by BIGINT NULL,
    amendment_reason VARCHAR(1000) NULL,
    amended_from_id BIGINT NULL,
    created_at DATETIME(6) NOT NULL,
    updated_at DATETIME(6) NOT NULL,
    PRIMARY KEY (id),
    KEY idx_consult_org (organization_id),
    KEY idx_consult_branch (branch_id),
    KEY idx_consult_patient (patient_id),
    KEY idx_consult_doctor (doctor_id),
    KEY idx_consult_appointment (appointment_id),
    KEY idx_consult_status (status),
    KEY idx_consult_branch_created (branch_id, created_at),
    CONSTRAINT fk_consult_org FOREIGN KEY (organization_id) REFERENCES organizations (id),
    CONSTRAINT fk_consult_branch FOREIGN KEY (branch_id) REFERENCES branches (id),
    CONSTRAINT fk_consult_amended_from FOREIGN KEY (amended_from_id) REFERENCES consultations (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE diagnoses (
    id BIGINT NOT NULL AUTO_INCREMENT,
    organization_id BIGINT NOT NULL,
    branch_id BIGINT NOT NULL,
    consultation_id BIGINT NOT NULL,
    code VARCHAR(40) NULL,
    description VARCHAR(500) NOT NULL,
    primary_diagnosis BIT(1) NOT NULL DEFAULT b'0',
    created_at DATETIME(6) NOT NULL,
    updated_at DATETIME(6) NOT NULL,
    PRIMARY KEY (id),
    KEY idx_diag_org (organization_id),
    KEY idx_diag_branch (branch_id),
    KEY idx_diag_consultation (consultation_id),
    CONSTRAINT fk_diag_org FOREIGN KEY (organization_id) REFERENCES organizations (id),
    CONSTRAINT fk_diag_branch FOREIGN KEY (branch_id) REFERENCES branches (id),
    CONSTRAINT fk_diag_consultation FOREIGN KEY (consultation_id) REFERENCES consultations (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE prescriptions (
    id BIGINT NOT NULL AUTO_INCREMENT,
    organization_id BIGINT NOT NULL,
    branch_id BIGINT NOT NULL,
    consultation_id BIGINT NOT NULL,
    patient_id BIGINT NOT NULL,
    doctor_id BIGINT NOT NULL,
    status VARCHAR(30) NOT NULL DEFAULT 'DRAFT',
    issued_at DATETIME(6) NULL,
    notes VARCHAR(2000) NULL,
    created_at DATETIME(6) NOT NULL,
    updated_at DATETIME(6) NOT NULL,
    PRIMARY KEY (id),
    KEY idx_presc_org (organization_id),
    KEY idx_presc_branch (branch_id),
    KEY idx_presc_consultation (consultation_id),
    KEY idx_presc_patient (patient_id),
    KEY idx_presc_doctor (doctor_id),
    KEY idx_presc_status (status),
    KEY idx_presc_branch_status (branch_id, status),
    CONSTRAINT fk_presc_org FOREIGN KEY (organization_id) REFERENCES organizations (id),
    CONSTRAINT fk_presc_branch FOREIGN KEY (branch_id) REFERENCES branches (id),
    CONSTRAINT fk_presc_consultation FOREIGN KEY (consultation_id) REFERENCES consultations (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE prescription_items (
    id BIGINT NOT NULL AUTO_INCREMENT,
    organization_id BIGINT NOT NULL,
    branch_id BIGINT NOT NULL,
    prescription_id BIGINT NOT NULL,
    medicine_name VARCHAR(200) NOT NULL,
    dosage VARCHAR(100) NULL,
    frequency VARCHAR(100) NULL,
    duration_days INT NULL,
    quantity INT NULL,
    instructions VARCHAR(500) NULL,
    created_at DATETIME(6) NOT NULL,
    updated_at DATETIME(6) NOT NULL,
    PRIMARY KEY (id),
    KEY idx_presc_item_org (organization_id),
    KEY idx_presc_item_branch (branch_id),
    KEY idx_presc_item_prescription (prescription_id),
    CONSTRAINT fk_presc_item_org FOREIGN KEY (organization_id) REFERENCES organizations (id),
    CONSTRAINT fk_presc_item_branch FOREIGN KEY (branch_id) REFERENCES branches (id),
    CONSTRAINT fk_presc_item_prescription FOREIGN KEY (prescription_id) REFERENCES prescriptions (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
