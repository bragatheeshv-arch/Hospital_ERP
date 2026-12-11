-- V6: pharmacy catalogue, dispensing, and inventory control.
-- Lane scope only: medicines, batches, dispensings, suppliers, stock ledger,
-- purchase orders, and inter-branch transfers. Cross-lane identifiers
-- (patients, prescriptions, users) are stored as BIGINT without FKs by contract.

CREATE TABLE medicines (
    id BIGINT NOT NULL AUTO_INCREMENT,
    organization_id BIGINT NOT NULL,
    name VARCHAR(200) NOT NULL,
    generic_name VARCHAR(200) NULL,
    category VARCHAR(80) NULL,
    manufacturer VARCHAR(200) NULL,
    form VARCHAR(60) NULL,
    strength VARCHAR(60) NULL,
    reorder_level INT NOT NULL DEFAULT 0,
    active BIT(1) NOT NULL DEFAULT b'1',
    created_at DATETIME(6) NOT NULL,
    updated_at DATETIME(6) NOT NULL,
    PRIMARY KEY (id),
    KEY idx_medicines_org (organization_id),
    KEY idx_medicines_name (name),
    KEY idx_medicines_active (active),
    CONSTRAINT fk_medicines_org FOREIGN KEY (organization_id) REFERENCES organizations (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE medicine_batches (
    id BIGINT NOT NULL AUTO_INCREMENT,
    organization_id BIGINT NOT NULL,
    branch_id BIGINT NOT NULL,
    medicine_id BIGINT NOT NULL,
    batch_number VARCHAR(80) NOT NULL,
    expiry_date DATE NOT NULL,
    purchase_price DECIMAL(12,2) NOT NULL DEFAULT 0.00,
    selling_price DECIMAL(12,2) NOT NULL DEFAULT 0.00,
    quantity_on_hand INT NOT NULL DEFAULT 0,
    created_at DATETIME(6) NOT NULL,
    updated_at DATETIME(6) NOT NULL,
    PRIMARY KEY (id),
    UNIQUE KEY uk_batch_branch_medicine_number (branch_id, medicine_id, batch_number),
    KEY idx_batch_branch (branch_id),
    KEY idx_batch_medicine (medicine_id),
    KEY idx_batch_org (organization_id),
    KEY idx_batch_expiry (expiry_date),
    CONSTRAINT fk_batch_org FOREIGN KEY (organization_id) REFERENCES organizations (id),
    CONSTRAINT fk_batch_branch FOREIGN KEY (branch_id) REFERENCES branches (id),
    CONSTRAINT fk_batch_medicine FOREIGN KEY (medicine_id) REFERENCES medicines (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE dispensings (
    id BIGINT NOT NULL AUTO_INCREMENT,
    organization_id BIGINT NOT NULL,
    branch_id BIGINT NOT NULL,
    prescription_id BIGINT NOT NULL,
    patient_id BIGINT NOT NULL,
    pharmacist_id BIGINT NOT NULL,
    dispensed_at DATETIME(6) NOT NULL,
    total_amount DECIMAL(12,2) NOT NULL DEFAULT 0.00,
    notes VARCHAR(1000) NULL,
    created_at DATETIME(6) NOT NULL,
    updated_at DATETIME(6) NOT NULL,
    PRIMARY KEY (id),
    UNIQUE KEY uk_dispensing_prescription (prescription_id),
    KEY idx_dispensing_branch (branch_id),
    KEY idx_dispensing_org (organization_id),
    KEY idx_dispensing_patient (patient_id),
    KEY idx_dispensing_time (dispensed_at),
    CONSTRAINT fk_dispensing_org FOREIGN KEY (organization_id) REFERENCES organizations (id),
    CONSTRAINT fk_dispensing_branch FOREIGN KEY (branch_id) REFERENCES branches (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE dispensing_items (
    id BIGINT NOT NULL AUTO_INCREMENT,
    dispensing_id BIGINT NOT NULL,
    medicine_id BIGINT NOT NULL,
    batch_id BIGINT NOT NULL,
    quantity INT NOT NULL,
    unit_price DECIMAL(12,2) NOT NULL DEFAULT 0.00,
    line_total DECIMAL(12,2) NOT NULL DEFAULT 0.00,
    created_at DATETIME(6) NOT NULL,
    updated_at DATETIME(6) NOT NULL,
    PRIMARY KEY (id),
    KEY idx_dispensing_item_dispensing (dispensing_id),
    KEY idx_dispensing_item_medicine (medicine_id),
    CONSTRAINT fk_dispensing_item_dispensing FOREIGN KEY (dispensing_id) REFERENCES dispensings (id),
    CONSTRAINT fk_dispensing_item_medicine FOREIGN KEY (medicine_id) REFERENCES medicines (id),
    CONSTRAINT fk_dispensing_item_batch FOREIGN KEY (batch_id) REFERENCES medicine_batches (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE suppliers (
    id BIGINT NOT NULL AUTO_INCREMENT,
    organization_id BIGINT NOT NULL,
    name VARCHAR(200) NOT NULL,
    contact_person VARCHAR(150) NULL,
    phone VARCHAR(40) NULL,
    email VARCHAR(160) NULL,
    address VARCHAR(400) NULL,
    active BIT(1) NOT NULL DEFAULT b'1',
    created_at DATETIME(6) NOT NULL,
    updated_at DATETIME(6) NOT NULL,
    PRIMARY KEY (id),
    KEY idx_suppliers_org (organization_id),
    KEY idx_suppliers_name (name),
    CONSTRAINT fk_suppliers_org FOREIGN KEY (organization_id) REFERENCES organizations (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE stock_movements (
    id BIGINT NOT NULL AUTO_INCREMENT,
    organization_id BIGINT NOT NULL,
    branch_id BIGINT NOT NULL,
    medicine_id BIGINT NOT NULL,
    batch_id BIGINT NULL,
    movement_type VARCHAR(40) NOT NULL,
    quantity INT NOT NULL,
    reference_type VARCHAR(40) NULL,
    reference_id BIGINT NULL,
    reason VARCHAR(500) NULL,
    performed_by BIGINT NULL,
    occurred_at DATETIME(6) NOT NULL,
    created_at DATETIME(6) NOT NULL,
    updated_at DATETIME(6) NOT NULL,
    PRIMARY KEY (id),
    KEY idx_movement_branch_time (branch_id, occurred_at),
    KEY idx_movement_org (organization_id),
    KEY idx_movement_medicine (medicine_id),
    KEY idx_movement_batch (batch_id),
    KEY idx_movement_type (movement_type),
    KEY idx_movement_reference (reference_type, reference_id),
    CONSTRAINT fk_movement_org FOREIGN KEY (organization_id) REFERENCES organizations (id),
    CONSTRAINT fk_movement_branch FOREIGN KEY (branch_id) REFERENCES branches (id),
    CONSTRAINT fk_movement_medicine FOREIGN KEY (medicine_id) REFERENCES medicines (id),
    CONSTRAINT fk_movement_batch FOREIGN KEY (batch_id) REFERENCES medicine_batches (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE purchase_orders (
    id BIGINT NOT NULL AUTO_INCREMENT,
    organization_id BIGINT NOT NULL,
    branch_id BIGINT NOT NULL,
    supplier_id BIGINT NOT NULL,
    po_number VARCHAR(40) NOT NULL,
    status VARCHAR(30) NOT NULL,
    ordered_at DATETIME(6) NOT NULL,
    expected_at DATETIME(6) NULL,
    received_at DATETIME(6) NULL,
    created_by BIGINT NULL,
    notes VARCHAR(1000) NULL,
    created_at DATETIME(6) NOT NULL,
    updated_at DATETIME(6) NOT NULL,
    PRIMARY KEY (id),
    UNIQUE KEY uk_po_org_number (organization_id, po_number),
    KEY idx_po_branch (branch_id),
    KEY idx_po_supplier (supplier_id),
    KEY idx_po_status (status),
    CONSTRAINT fk_po_org FOREIGN KEY (organization_id) REFERENCES organizations (id),
    CONSTRAINT fk_po_branch FOREIGN KEY (branch_id) REFERENCES branches (id),
    CONSTRAINT fk_po_supplier FOREIGN KEY (supplier_id) REFERENCES suppliers (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE purchase_order_items (
    id BIGINT NOT NULL AUTO_INCREMENT,
    purchase_order_id BIGINT NOT NULL,
    medicine_id BIGINT NOT NULL,
    quantity_ordered INT NOT NULL,
    quantity_received INT NOT NULL DEFAULT 0,
    unit_cost DECIMAL(12,2) NOT NULL DEFAULT 0.00,
    created_at DATETIME(6) NOT NULL,
    updated_at DATETIME(6) NOT NULL,
    PRIMARY KEY (id),
    KEY idx_po_item_po (purchase_order_id),
    KEY idx_po_item_medicine (medicine_id),
    CONSTRAINT fk_po_item_po FOREIGN KEY (purchase_order_id) REFERENCES purchase_orders (id),
    CONSTRAINT fk_po_item_medicine FOREIGN KEY (medicine_id) REFERENCES medicines (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE stock_transfers (
    id BIGINT NOT NULL AUTO_INCREMENT,
    organization_id BIGINT NOT NULL,
    from_branch_id BIGINT NOT NULL,
    to_branch_id BIGINT NOT NULL,
    transfer_number VARCHAR(40) NOT NULL,
    status VARCHAR(30) NOT NULL,
    requested_by BIGINT NULL,
    approved_by BIGINT NULL,
    dispatched_at DATETIME(6) NULL,
    received_at DATETIME(6) NULL,
    notes VARCHAR(1000) NULL,
    created_at DATETIME(6) NOT NULL,
    updated_at DATETIME(6) NOT NULL,
    PRIMARY KEY (id),
    UNIQUE KEY uk_transfer_org_number (organization_id, transfer_number),
    KEY idx_transfer_from (from_branch_id),
    KEY idx_transfer_to (to_branch_id),
    KEY idx_transfer_status (status),
    CONSTRAINT fk_transfer_org FOREIGN KEY (organization_id) REFERENCES organizations (id),
    CONSTRAINT fk_transfer_from FOREIGN KEY (from_branch_id) REFERENCES branches (id),
    CONSTRAINT fk_transfer_to FOREIGN KEY (to_branch_id) REFERENCES branches (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE stock_transfer_items (
    id BIGINT NOT NULL AUTO_INCREMENT,
    stock_transfer_id BIGINT NOT NULL,
    medicine_id BIGINT NOT NULL,
    batch_id BIGINT NULL,
    quantity INT NOT NULL,
    created_at DATETIME(6) NOT NULL,
    updated_at DATETIME(6) NOT NULL,
    PRIMARY KEY (id),
    KEY idx_transfer_item_transfer (stock_transfer_id),
    KEY idx_transfer_item_medicine (medicine_id),
    CONSTRAINT fk_transfer_item_transfer FOREIGN KEY (stock_transfer_id) REFERENCES stock_transfers (id),
    CONSTRAINT fk_transfer_item_medicine FOREIGN KEY (medicine_id) REFERENCES medicines (id),
    CONSTRAINT fk_transfer_item_batch FOREIGN KEY (batch_id) REFERENCES medicine_batches (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
