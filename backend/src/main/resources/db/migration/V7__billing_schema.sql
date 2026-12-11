-- V7: billing and finance — invoices, invoice items, payments, refunds.
-- Financial history is append-only: nothing in this schema is deleted by the
-- application. Invoice cancellation and refunds are status transitions.
-- patient_id references the clinical lane's patients table (V3, earlier than V7).
-- consultation/laboratory/pharmacy references live in invoice_items.reference_id
-- as plain ids (the referenced row is identified by item_type).

CREATE TABLE invoices (
    id BIGINT NOT NULL AUTO_INCREMENT,
    organization_id BIGINT NOT NULL,
    branch_id BIGINT NOT NULL,
    invoice_number VARCHAR(40) NOT NULL,
    patient_id BIGINT NOT NULL,
    status VARCHAR(30) NOT NULL,
    subtotal DECIMAL(12,2) NOT NULL,
    discount_amount DECIMAL(12,2) NOT NULL DEFAULT 0.00,
    tax_rate DECIMAL(5,2) NOT NULL DEFAULT 0.00,
    tax_amount DECIMAL(12,2) NOT NULL DEFAULT 0.00,
    total_amount DECIMAL(12,2) NOT NULL,
    amount_paid DECIMAL(12,2) NOT NULL DEFAULT 0.00,
    balance_due DECIMAL(12,2) NOT NULL,
    notes VARCHAR(1000) NULL,
    issued_at DATETIME(6) NOT NULL,
    due_at DATE NULL,
    created_by BIGINT NULL,
    cancelled_reason VARCHAR(500) NULL,
    created_at DATETIME(6) NOT NULL,
    updated_at DATETIME(6) NOT NULL,
    PRIMARY KEY (id),
    UNIQUE KEY uk_invoice_number (invoice_number),
    KEY idx_invoice_org (organization_id),
    KEY idx_invoice_branch (branch_id),
    KEY idx_invoice_patient (patient_id),
    KEY idx_invoice_status (status),
    KEY idx_invoice_issued (issued_at),
    KEY idx_invoice_branch_issued (branch_id, issued_at),
    CONSTRAINT fk_invoice_org FOREIGN KEY (organization_id) REFERENCES organizations (id),
    CONSTRAINT fk_invoice_branch FOREIGN KEY (branch_id) REFERENCES branches (id),
    CONSTRAINT fk_invoice_patient FOREIGN KEY (patient_id) REFERENCES patients (id),
    CONSTRAINT fk_invoice_created_by FOREIGN KEY (created_by) REFERENCES users (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE invoice_items (
    id BIGINT NOT NULL AUTO_INCREMENT,
    invoice_id BIGINT NOT NULL,
    item_type VARCHAR(40) NOT NULL,
    description VARCHAR(250) NOT NULL,
    reference_id BIGINT NULL,
    quantity INT NOT NULL,
    unit_price DECIMAL(12,2) NOT NULL,
    line_total DECIMAL(12,2) NOT NULL,
    created_at DATETIME(6) NOT NULL,
    updated_at DATETIME(6) NOT NULL,
    PRIMARY KEY (id),
    KEY idx_invoice_item_invoice (invoice_id),
    CONSTRAINT fk_invoice_item_invoice FOREIGN KEY (invoice_id) REFERENCES invoices (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE payments (
    id BIGINT NOT NULL AUTO_INCREMENT,
    organization_id BIGINT NOT NULL,
    branch_id BIGINT NOT NULL,
    invoice_id BIGINT NOT NULL,
    receipt_number VARCHAR(40) NOT NULL,
    amount DECIMAL(12,2) NOT NULL,
    method VARCHAR(30) NOT NULL,
    reference VARCHAR(120) NULL,
    received_by BIGINT NULL,
    received_at DATETIME(6) NOT NULL,
    notes VARCHAR(1000) NULL,
    created_at DATETIME(6) NOT NULL,
    updated_at DATETIME(6) NOT NULL,
    PRIMARY KEY (id),
    UNIQUE KEY uk_payment_receipt (receipt_number),
    KEY idx_payment_org (organization_id),
    KEY idx_payment_branch (branch_id),
    KEY idx_payment_invoice (invoice_id),
    KEY idx_payment_branch_received (branch_id, received_at),
    CONSTRAINT fk_payment_org FOREIGN KEY (organization_id) REFERENCES organizations (id),
    CONSTRAINT fk_payment_branch FOREIGN KEY (branch_id) REFERENCES branches (id),
    CONSTRAINT fk_payment_invoice FOREIGN KEY (invoice_id) REFERENCES invoices (id),
    CONSTRAINT fk_payment_received_by FOREIGN KEY (received_by) REFERENCES users (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE refunds (
    id BIGINT NOT NULL AUTO_INCREMENT,
    organization_id BIGINT NOT NULL,
    branch_id BIGINT NOT NULL,
    invoice_id BIGINT NOT NULL,
    payment_id BIGINT NULL,
    amount DECIMAL(12,2) NOT NULL,
    reason VARCHAR(500) NOT NULL,
    approved_by BIGINT NULL,
    refunded_at DATETIME(6) NOT NULL,
    created_at DATETIME(6) NOT NULL,
    updated_at DATETIME(6) NOT NULL,
    PRIMARY KEY (id),
    KEY idx_refund_org (organization_id),
    KEY idx_refund_branch (branch_id),
    KEY idx_refund_invoice (invoice_id),
    KEY idx_refund_payment (payment_id),
    KEY idx_refund_branch_refunded (branch_id, refunded_at),
    CONSTRAINT fk_refund_org FOREIGN KEY (organization_id) REFERENCES organizations (id),
    CONSTRAINT fk_refund_branch FOREIGN KEY (branch_id) REFERENCES branches (id),
    CONSTRAINT fk_refund_invoice FOREIGN KEY (invoice_id) REFERENCES invoices (id),
    CONSTRAINT fk_refund_payment FOREIGN KEY (payment_id) REFERENCES payments (id),
    CONSTRAINT fk_refund_approved_by FOREIGN KEY (approved_by) REFERENCES users (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Monotonic document-number allocator. One row per scope ("INVOICE:<branch>:<year>",
-- "RECEIPT:<yyyyMMdd>"); the upsert takes the row lock that serialises concurrent
-- document creation inside the surrounding transaction.
CREATE TABLE billing_number_sequences (
    id BIGINT NOT NULL AUTO_INCREMENT,
    scope_key VARCHAR(80) NOT NULL,
    next_value BIGINT NOT NULL,
    created_at DATETIME(6) NOT NULL,
    updated_at DATETIME(6) NOT NULL,
    PRIMARY KEY (id),
    UNIQUE KEY uk_billing_sequence_scope (scope_key)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
