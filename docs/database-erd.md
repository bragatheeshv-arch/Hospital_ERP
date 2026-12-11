# Database ERD — Centralized Multi-Branch Medical ERP

**Engine:** MySQL 8 (InnoDB, `utf8mb4`).
**Schema management:** Flyway, forward-only. `spring.jpa.hibernate.ddl-auto=validate` — Hibernate never creates or alters tables.
**Scope:** 41 physical tables plus one derived stock projection (`v_inventory_stock`). Tenant keys (`organization_id`, `branch_id`) are marked in the diagram and enumerated in the scope table.

Column conventions: `id BIGINT AUTO_INCREMENT` primary key; `created_at` / `updated_at` `DATETIME(6)` UTC (except `audit_logs`, insert-only); money `DECIMAL(12,2)`; enums `VARCHAR(40)`; booleans `BIT(1)`; business numbers are unique strings scoped by organization or branch.

---

## 1. Entity-relationship diagram

```mermaid
erDiagram
    ORGANIZATIONS {
        bigint id PK
        string code UK
        string name
        string currency
        string timezone
        boolean active
        datetime created_at
    }
    BRANCHES {
        bigint id PK
        bigint organization_id FK "tenant"
        string code
        string name
        string city
        string timezone
        boolean active
    }
    DEPARTMENTS {
        bigint id PK
        bigint branch_id FK "tenant"
        string name
        string code
        string kind
        boolean active
    }
    PERMISSIONS {
        bigint id PK
        string code UK
        string module
    }
    ROLES {
        bigint id PK
        string code UK
        string name
        boolean system_role
    }
    ROLE_PERMISSIONS {
        bigint role_id PK
        bigint permission_id FK
    }
    USERS {
        bigint id PK
        bigint organization_id FK "tenant"
        bigint home_branch_id FK
        string email UK
        string password_hash
        string full_name
        boolean enabled
        int failed_login_attempts
        datetime locked_until
        boolean must_change_password
    }
    USER_ROLES {
        bigint user_id PK
        bigint role_id FK
    }
    USER_BRANCH_ASSIGNMENTS {
        bigint id PK
        bigint user_id FK
        bigint branch_id FK "tenant"
        string assignment_role
        boolean active
    }
    REFRESH_TOKENS {
        bigint id PK
        bigint user_id FK
        string token_hash UK
        datetime expires_at
        datetime revoked_at
        string replaced_by_hash
        string ip_address
    }
    PATIENTS {
        bigint id PK
        bigint organization_id FK "tenant"
        bigint branch_id FK "tenant"
        string patient_number
        string first_name
        string last_name
        date date_of_birth
        string gender
        string phone
        string status
    }
    PATIENT_IDENTIFIERS {
        bigint id PK
        bigint organization_id FK "tenant"
        bigint branch_id FK "tenant"
        bigint patient_id FK
        string identifier_type
        string identifier_value
        boolean verified
    }
    DOCTORS {
        bigint id PK
        bigint organization_id FK "tenant"
        bigint branch_id FK "tenant"
        bigint user_id FK
        bigint department_id FK
        string employee_code
        string first_name
        string last_name
        string specialty
        string license_number
        decimal consultation_fee
        int slot_minutes
        string status
    }
    APPOINTMENTS {
        bigint id PK
        bigint organization_id FK "tenant"
        bigint branch_id FK "tenant"
        bigint patient_id FK
        bigint doctor_id FK
        bigint department_id FK
        date appointment_date
        time start_time
        time end_time
        string status
        string reason
    }
    CONSULTATIONS {
        bigint id PK
        bigint organization_id FK "tenant"
        bigint branch_id FK "tenant"
        bigint appointment_id FK
        bigint patient_id FK
        bigint doctor_id FK
        string status
        text chief_complaint
        text assessment
        text plan
        datetime started_at
        datetime finalized_at
    }
    DIAGNOSES {
        bigint id PK
        bigint organization_id FK "tenant"
        bigint branch_id FK "tenant"
        bigint consultation_id FK
        string icd10_code
        string description
        string diagnosis_type
    }
    PRESCRIPTIONS {
        bigint id PK
        bigint organization_id FK "tenant"
        bigint branch_id FK "tenant"
        bigint consultation_id FK
        bigint patient_id FK
        bigint doctor_id FK
        string prescription_number
        string status
        datetime issued_at
    }
    PRESCRIPTION_ITEMS {
        bigint id PK
        bigint organization_id FK "tenant"
        bigint branch_id FK "tenant"
        bigint prescription_id FK
        bigint medicine_id FK
        string dosage
        string frequency
        int duration_days
        int quantity_prescribed
        int quantity_dispensed
    }
    LAB_TESTS {
        bigint id PK
        bigint organization_id FK "catalog"
        string code
        string name
        string category
        string specimen_type
        decimal price
        boolean active
    }
    LAB_REQUESTS {
        bigint id PK
        bigint organization_id FK "tenant"
        bigint branch_id FK "tenant"
        string request_number
        bigint patient_id FK
        bigint consultation_id FK
        bigint doctor_id FK
        string priority
        string status
        datetime requested_at
        datetime released_at
    }
    LAB_REQUEST_ITEMS {
        bigint id PK
        bigint organization_id FK "tenant"
        bigint branch_id FK "tenant"
        bigint lab_request_id FK
        bigint lab_test_id FK
        string status
        string result_value
        string result_unit
        string reference_range
        string result_flag
        bigint entered_by FK
        datetime entered_at
        bigint verified_by FK
        datetime verified_at
    }
    LAB_RESULT_ATTACHMENTS {
        bigint id PK
        bigint organization_id FK "tenant"
        bigint branch_id FK "tenant"
        bigint lab_request_item_id FK
        bigint document_id FK
        string caption
    }
    MEDICINES {
        bigint id PK
        bigint organization_id FK "catalog"
        string code
        string name
        string generic_name
        string dosage_form
        string strength
        int reorder_level
        boolean active
    }
    SUPPLIERS {
        bigint id PK
        bigint organization_id FK "catalog"
        string code
        string name
        string phone
        string email
        boolean active
    }
    MEDICINE_BATCHES {
        bigint id PK
        bigint organization_id FK "tenant"
        bigint branch_id FK "tenant"
        bigint medicine_id FK
        bigint supplier_id FK
        string batch_number
        date expiry_date
        int quantity_received
        int quantity_available
        decimal purchase_price
        decimal selling_price
        string status
    }
    INVENTORY {
        bigint branch_id PK
        bigint medicine_id PK
        int quantity_on_hand
        int batch_count
        date earliest_expiry
        int reorder_level
    }
    STOCK_MOVEMENTS {
        bigint id PK
        bigint organization_id FK "tenant"
        bigint branch_id FK "tenant"
        bigint medicine_id FK
        bigint batch_id FK
        string movement_type
        int quantity_delta
        int quantity_after
        string reference_type
        bigint reference_id
        datetime occurred_at
    }
    PURCHASE_ORDERS {
        bigint id PK
        bigint organization_id FK "tenant"
        bigint branch_id FK "tenant"
        string po_number
        bigint supplier_id FK
        string status
        date order_date
        date expected_date
        decimal grand_total
        bigint approved_by FK
    }
    PURCHASE_ORDER_ITEMS {
        bigint id PK
        bigint organization_id FK "tenant"
        bigint branch_id FK "tenant"
        bigint purchase_order_id FK
        bigint medicine_id FK
        int quantity_ordered
        int quantity_received
        decimal unit_cost
    }
    STOCK_TRANSFERS {
        bigint id PK
        bigint organization_id FK "tenant"
        bigint branch_id FK "tenant"
        string transfer_number
        bigint from_branch_id FK
        bigint to_branch_id FK
        string status
        bigint requested_by FK
        bigint approved_by FK
        datetime shipped_at
        datetime received_at
    }
    STOCK_TRANSFER_ITEMS {
        bigint id PK
        bigint organization_id FK "tenant"
        bigint branch_id FK "tenant"
        bigint stock_transfer_id FK
        bigint medicine_id FK
        bigint medicine_batch_id FK
        int quantity
        int received_quantity
    }
    INVOICES {
        bigint id PK
        bigint organization_id FK "tenant"
        bigint branch_id FK "tenant"
        string invoice_number
        bigint patient_id FK
        bigint consultation_id FK
        bigint appointment_id FK
        string status
        date issue_date
        decimal grand_total
        decimal amount_paid
        decimal balance_due
    }
    INVOICE_ITEMS {
        bigint id PK
        bigint organization_id FK "tenant"
        bigint branch_id FK "tenant"
        bigint invoice_id FK
        string item_type
        bigint reference_id
        string description
        int quantity
        decimal unit_price
        decimal line_total
    }
    PAYMENTS {
        bigint id PK
        bigint organization_id FK "tenant"
        bigint branch_id FK "tenant"
        string payment_number
        bigint invoice_id FK
        string method
        decimal amount
        string status
        datetime paid_at
        bigint received_by FK
    }
    REFUNDS {
        bigint id PK
        bigint organization_id FK "tenant"
        bigint branch_id FK "tenant"
        string refund_number
        bigint payment_id FK
        bigint invoice_id FK
        decimal amount
        string status
        bigint approved_by FK
        datetime processed_at
    }
    EMPLOYEES {
        bigint id PK
        bigint organization_id FK "tenant"
        bigint branch_id FK "tenant"
        bigint user_id FK
        bigint department_id FK
        string employee_number
        string first_name
        string last_name
        string designation
        string employment_type
        date hire_date
        decimal salary
        string status
    }
    ATTENDANCE {
        bigint id PK
        bigint organization_id FK "tenant"
        bigint branch_id FK "tenant"
        bigint employee_id FK
        date work_date
        time check_in
        time check_out
        string status
        decimal hours_worked
    }
    LEAVE_REQUESTS {
        bigint id PK
        bigint organization_id FK "tenant"
        bigint branch_id FK "tenant"
        bigint employee_id FK
        string leave_type
        date start_date
        date end_date
        int days_count
        string status
        bigint decided_by FK
    }
    NOTIFICATIONS {
        bigint id PK
        bigint organization_id FK "tenant"
        bigint branch_id FK "tenant"
        bigint user_id FK
        string type
        string title
        string channel
        string status
        datetime read_at
        datetime sent_at
        string reference_type
        bigint reference_id
    }
    DOCUMENTS {
        bigint id PK
        bigint organization_id FK "tenant"
        bigint branch_id FK "tenant"
        string owner_type
        bigint owner_id
        string file_name
        string storage_key
        string content_type
        bigint size_bytes
        string sha256
        bigint uploaded_by FK
        datetime deleted_at
    }
    AUDIT_LOGS {
        bigint id PK
        bigint organization_id FK
        bigint branch_id FK
        bigint user_id FK
        string user_email
        string action
        string entity_type
        string entity_id
        string correlation_id
        datetime created_at
    }
    SYSTEM_SETTINGS {
        bigint id PK
        bigint organization_id FK
        string setting_key
        string setting_value
    }

    ORGANIZATIONS ||--o{ BRANCHES : owns
    ORGANIZATIONS ||--o{ USERS : employs
    ORGANIZATIONS ||--o{ SYSTEM_SETTINGS : configures
    ORGANIZATIONS o|--o{ AUDIT_LOGS : scopes
    BRANCHES ||--o{ DEPARTMENTS : contains
    BRANCHES ||--o{ USER_BRANCH_ASSIGNMENTS : grants
    BRANCHES o|--o{ USERS : home_branch
    USERS ||--o{ USER_ROLES : holds
    ROLES ||--o{ USER_ROLES : assigned
    ROLES ||--o{ ROLE_PERMISSIONS : grants
    PERMISSIONS ||--o{ ROLE_PERMISSIONS : granted
    USERS ||--o{ REFRESH_TOKENS : authenticates
    BRANCHES ||--o{ PATIENTS : registers
    PATIENTS ||--o{ PATIENT_IDENTIFIERS : identified_by
    BRANCHES ||--o{ DOCTORS : staffs
    DEPARTMENTS ||--o{ DOCTORS : places
    USERS o|--o{ DOCTORS : login_optional
    PATIENTS ||--o{ APPOINTMENTS : books
    DOCTORS ||--o{ APPOINTMENTS : sees
    BRANCHES ||--o{ APPOINTMENTS : hosts
    APPOINTMENTS ||--o| CONSULTATIONS : produces
    PATIENTS ||--o{ CONSULTATIONS : attends
    DOCTORS ||--o{ CONSULTATIONS : performs
    CONSULTATIONS ||--o{ DIAGNOSES : concludes
    CONSULTATIONS ||--o{ PRESCRIPTIONS : issues
    PATIENTS ||--o{ PRESCRIPTIONS : receives
    PRESCRIPTIONS ||--o{ PRESCRIPTION_ITEMS : contains
    MEDICINES ||--o{ PRESCRIPTION_ITEMS : prescribed
    PATIENTS ||--o{ LAB_REQUESTS : for
    CONSULTATIONS o|--o{ LAB_REQUESTS : orders
    LAB_REQUESTS ||--o{ LAB_REQUEST_ITEMS : contains
    LAB_TESTS ||--o{ LAB_REQUEST_ITEMS : instantiates
    LAB_REQUEST_ITEMS ||--o{ LAB_RESULT_ATTACHMENTS : attaches
    DOCUMENTS ||--o{ LAB_RESULT_ATTACHMENTS : evidence
    BRANCHES ||--o{ MEDICINE_BATCHES : stocks
    MEDICINES ||--o{ MEDICINE_BATCHES : batched_as
    SUPPLIERS o|--o{ MEDICINE_BATCHES : supplies
    BRANCHES ||--o{ STOCK_MOVEMENTS : records
    MEDICINES ||--o{ STOCK_MOVEMENTS : moves
    MEDICINE_BATCHES o|--o{ STOCK_MOVEMENTS : sourced_from
    SUPPLIERS ||--o{ PURCHASE_ORDERS : fulfils
    BRANCHES ||--o{ PURCHASE_ORDERS : orders
    PURCHASE_ORDERS ||--o{ PURCHASE_ORDER_ITEMS : contains
    MEDICINES ||--o{ PURCHASE_ORDER_ITEMS : ordered
    BRANCHES ||--o{ STOCK_TRANSFERS : originates
    STOCK_TRANSFERS ||--o{ STOCK_TRANSFER_ITEMS : contains
    MEDICINES ||--o{ STOCK_TRANSFER_ITEMS : moves
    MEDICINE_BATCHES ||--o{ STOCK_TRANSFER_ITEMS : ships
    BRANCHES ||--o{ INVOICES : bills
    PATIENTS ||--o{ INVOICES : owes
    INVOICES ||--o{ INVOICE_ITEMS : contains
    INVOICES ||--o{ PAYMENTS : settled_by
    PAYMENTS ||--o{ REFUNDS : reversed_by
    INVOICES ||--o{ REFUNDS : credited_by
    BRANCHES ||--o{ EMPLOYEES : employs
    DEPARTMENTS ||--o{ EMPLOYEES : places
    USERS o|--o{ EMPLOYEES : linked_account
    EMPLOYEES ||--o{ ATTENDANCE : logs
    EMPLOYEES ||--o{ LEAVE_REQUESTS : requests
    USERS ||--o{ NOTIFICATIONS : receives
    USERS ||--o{ DOCUMENTS : uploads
    USERS o|--o{ AUDIT_LOGS : acts
    BRANCHES ||--o{ INVENTORY : projects
    MEDICINES ||--o{ INVENTORY : projects
```

`INVENTORY` is not a table. It is the read model `v_inventory_stock`, grouped from `medicine_batches`:

```sql
CREATE OR REPLACE VIEW v_inventory_stock AS
SELECT b.organization_id,
       b.branch_id,
       b.medicine_id,
       SUM(b.quantity_available)                    AS quantity_on_hand,
       COUNT(*)                                     AS batch_count,
       MIN(b.expiry_date)                           AS earliest_expiry,
       m.reorder_level
FROM medicine_batches b
JOIN medicines m ON m.id = b.medicine_id
WHERE b.quantity_available > 0
  AND b.status = 'ACTIVE'
GROUP BY b.organization_id, b.branch_id, b.medicine_id, m.reorder_level;
```

The view is read-only and mapped as an immutable projection. Writes always go to `medicine_batches` and `stock_movements`.

---

## 2. Table scope and tenant keys

`O` = `organization_id` present. `B` = `branch_id` present. `—` = not tenant-scoped. Every `O`/`B` column is `NOT NULL` unless noted. The isolation rule and its exceptions are in [`branch-data-isolation.md`](branch-data-isolation.md).

| Table | Migration | O | B | Notes |
|-------|-----------|---|---|-------|
| `organizations` | V1 | — | — | Tenant root; `code` unique globally |
| `branches` | V1 | yes | — | Belongs to one organization; `code` unique per organization |
| `departments` | V1 | via branch | yes | `code` unique per branch |
| `users` | V1 | yes | home_branch only | Identity is organization-scoped; branch reach comes from assignments |
| `roles` | V1 | — | — | Global system catalog; `code` unique |
| `permissions` | V1 | — | — | Global system catalog; `code` unique |
| `user_roles` | V1 | — | — | Join table, composite PK |
| `role_permissions` | V1 | — | — | Join table, composite PK |
| `user_branch_assignments` | V1 | via branch | yes | Unique `(user_id, branch_id)`; `active` flag |
| `refresh_tokens` | V1 | via user | — | Hash only; never the raw token |
| `patients` | V3 | yes | yes | `patient_number` unique per organization |
| `patient_identifiers` | V3 | yes | yes | Duplicate identifier values rejected per organization |
| `doctors` | V3 | yes | yes | `license_number` unique per organization; optional `user_id` |
| `appointments` | V3 | yes | yes | Slot conflict enforced in service inside a transaction |
| `consultations` | V4 | yes | yes | One per appointment; immutable after finalize |
| `diagnoses` | V4 | yes | yes | ICD-10 code plus description |
| `prescriptions` | V4 | yes | yes | `prescription_number` unique per organization |
| `prescription_items` | V4 | yes | yes | Quantity dispensed updated during dispensing |
| `lab_tests` | V5 | yes | — | Organization catalog; `code` unique per organization |
| `lab_requests` | V5 | yes | yes | `request_number` unique per organization |
| `lab_request_items` | V5 | yes | yes | Implements the spec's `lab_results` (see mapping) |
| `lab_result_attachments` | V5 | yes | yes | Joins a result item to a stored document |
| `medicines` | V6 | yes | — | Organization catalog; `code` unique per organization |
| `medicine_batches` | V6 | yes | yes | `batch_number` unique per branch+medicine |
| `suppliers` | V6 | yes | — | Organization catalog; `code` unique per organization |
| `v_inventory_stock` | V6 | yes | yes | Derived view, no writes |
| `stock_movements` | V6 | yes | yes | Append-only ledger; never updated or deleted |
| `purchase_orders` | V6 | yes | yes | `po_number` unique per organization |
| `purchase_order_items` | V6 | yes | yes | Quantity received accumulates per receipt |
| `stock_transfers` | V6 | yes | yes | `branch_id` mirrors `from_branch_id`; `to_branch_id` also FK |
| `stock_transfer_items` | V6 | yes | yes | `branch_id` mirrors the transfer's from-branch |
| `invoices` | V7 | yes | yes | `invoice_number` unique per organization |
| `invoice_items` | V7 | yes | yes | `reference_id` points at consultation/lab/Rx/dispense by type |
| `payments` | V7 | yes | yes | `payment_number` unique per organization |
| `refunds` | V7 | yes | yes | `refund_number` unique per organization |
| `employees` | V8 | yes | yes | `employee_number` unique per organization; salary gated by `SALARY_READ` |
| `attendance` | V8 | yes | yes | Unique `(employee_id, work_date)` |
| `leave_requests` | V8 | yes | yes | Decision columns filled by `HR_APPROVE` holder |
| `notifications` | V9 | yes | nullable | Org-wide notifications have no branch |
| `documents` | V9 | yes | nullable | Organization documents have no branch; owner decides |
| `audit_logs` | V1 | nullable | nullable | Insert-only; no `updated_at` |
| `system_settings` | V1 | nullable | — | `NULL` organization = platform default; unique `(organization_id, setting_key)` |
| `refresh_tokens` | V1 | via user | — | Rotated and revoked, never deleted during the session lifetime |

---

## 3. Major relationships

### Identity, tenancy and authorization

- `organizations` is the tenant root. `branches` belong to exactly one organization and are the unit of operational isolation.
- `users` belong to one organization and may have a `home_branch_id`. Cross-branch reach is **not** a user column: it is the set of active rows in `user_branch_assignments`. The home branch is implicitly added to that set at authentication time.
- `roles` and `permissions` are global catalogs. `user_roles` is many-to-many; `role_permissions` is many-to-many. A user's effective permissions are the union of the permissions of all assigned roles. Twelve system roles are seeded; `system_role = 1` protects them from deletion.
- `refresh_tokens` is one-to-many from `users`. The raw token is never stored; `token_hash` is a SHA-256 hex digest with a unique index. `replaced_by_hash` records rotation lineage; a non-null `revoked_at` means the token cannot be used again.
- `audit_logs` has no FK to users on purpose: audit history must survive user deletion and is written with `REQUIRES_NEW`. `user_id` and `user_email` are denormalized snapshots.

### Clinical

- `patients` carries the demographic record and the organization-unique `patient_number`. `patient_identifiers` holds national ID, passport, insurance and similar values, one row per type/value, with a `verified` flag.
- `doctors` may link to a login (`user_id`, nullable) or exist as a non-login consultant. The doctor row carries the clinical profile (specialty, license, consultation fee, slot length); the user row carries authentication and role.
- `appointments` link patient, doctor, branch and optional department. `(doctor_id, appointment_date, start_time)` is indexed and the service enforces no overlapping active appointment for the same doctor. `end_time` is derived from `doctors.slot_minutes`.
- `consultations` is zero-or-one per appointment and always linked to patient and doctor. Diagnoses, prescriptions and lab requests all hang off the consultation, which is the clinical anchor. A finalized consultation is immutable; amendments are new rows plus an audit action, not in-place edits.
- `prescription_items` references the medicine catalog. `quantity_dispensed` is updated by the pharmacy transaction; it can never exceed `quantity_prescribed`.

### Laboratory

- `lab_tests` is an organization catalog (shared by all branches).
- `lab_requests` is the order header: patient, optional consultation, ordering doctor, priority, status, timestamps for collection, result, verification and release.
- `lab_request_items` is the result record (`lab_results` in the specification): one row per ordered test, holding `result_value`, `result_unit`, `reference_range`, `result_flag`, free-text `result_text`, and the entering/verifying user and timestamps.
- `lab_result_attachments` links a result item to `documents`, so scanned instrument output or PDFs live in the document store, not in the database.

### Pharmacy and inventory

- `medicines` is the organization catalog. `medicine_batches` is the branch-level stock lot: one row per medicine, branch, batch number and expiry. `quantity_available` is the authoritative on-hand counter for that lot.
- `stock_movements` is the append-only ledger. Every change to `quantity_available` writes a row with a signed `quantity_delta`, the resulting `quantity_after`, the movement type and the reference (prescription item, purchase order, transfer, adjustment). The ledger is the audit trail for stock; the batch counter is the fast read.
- `v_inventory_stock` aggregates active batches per branch and medicine. Low-stock detection compares `quantity_on_hand` with `medicines.reorder_level`.
- FEFO (first-expiry-first-out) is applied at dispense: candidate batches are ordered by `expiry_date ASC`, then `id ASC`, and only non-expired, active batches with `quantity_available > 0` are eligible.
- `purchase_orders` → `purchase_order_items` records procurement. Receiving a line creates or tops up a `medicine_batches` row and writes a `PURCHASE_RECEIPT` movement.
- `stock_transfers` has **two** branch references: `branch_id`/`from_branch_id` (the owning/source branch, identical values) and `to_branch_id`. This keeps every business row carrying a single tenant `branch_id` while still modelling the destination. Receiving writes paired `TRANSFER_OUT` and `TRANSFER_IN` movements plus decrements/increments the respective batches.

### Billing

- `invoices` belongs to a patient and a branch, optionally to a consultation and appointment. `invoice_items` is polymorphic by `item_type` (`CONSULTATION`, `LAB`, `PHARMACY`, `PROCEDURE`, `OTHER`) with `reference_id` pointing at the source record.
- `payments` is one-to-many from invoices; `refunds` is one-to-many from payments and also references the invoice for reporting. `invoices.amount_paid` and `balance_due` are maintained in the same transaction as the payment/refund, never recomputed lazily.
- Money rows are never deleted. A cancelled invoice keeps its items and payments; a voided payment keeps the row with `status = 'VOIDED'`.

### HR

- `employees` is branch-scoped and may link to a `users` row (`user_id`, nullable) so a doctor or nurse can also be an employee. `department_id` places the employee in the branch structure.
- `attendance` is unique per employee per work date. `leave_requests` carries the decision (`decided_by`, `decided_at`, `decision_note`) and drives `attendance.status = 'LEAVE'` on approval.

### Platform

- `notifications` is per recipient (`user_id`) and per channel. `reference_type`/`reference_id` point at the record that triggered it; the inbox query is `user_id = principal AND read_at IS NULL`.
- `documents` is the metadata row for an object in the storage backend. `owner_type`/`owner_id` bind it to a patient, consultation, lab item, employee or invoice. `deleted_at` is a soft delete; the object is removed by retention only after the owning record's legal retention allows it.
- `audit_logs` is insert-only, indexed by organization, branch, user, action, entity and time. `details` is capped at 2000 characters and must never contain clinical content.
- `system_settings` is key/value per organization, with `NULL` organization reserved for platform defaults. The unique key is `(organization_id, setting_key)`.

---

## 4. Specification-to-implementation mapping

| Specification name | Implemented as | Reason |
|--------------------|----------------|--------|
| `lab_results` | Result columns on `lab_request_items` (`result_value`, `result_unit`, `reference_range`, `result_flag`, `result_text`, `entered_by/at`, `verified_by/at`) plus `lab_result_attachments` | A result is one row per ordered test; a separate table would duplicate the order/patient/branch keys for no gain. Files are attachments, not result rows. |
| `inventory` | Read model `v_inventory_stock` over `medicine_batches` + `medicines`; no physical table | Stock is the sum of live batches. A materialized `inventory` table would be a second source of truth that can drift from the ledger. |
| Everything else | Same name as the specification | — |

`lab_requests.status` and `lab_request_items.status` are separate: the header tracks the order lifecycle, each item tracks its own result lifecycle. A request is `RELEASED` only when every item is verified and at least one release action has been recorded.

---

## 5. Status columns and allowed transitions

| Table | Column | Values |
|-------|--------|--------|
| `appointments` | `status` | `SCHEDULED`, `CHECKED_IN`, `IN_CONSULTATION`, `COMPLETED`, `CANCELLED`, `NO_SHOW` |
| `consultations` | `status` | `DRAFT`, `FINALIZED`, `AMENDED` |
| `prescriptions` | `status` | `PENDING`, `PARTIALLY_DISPENSED`, `DISPENSED`, `CANCELLED` |
| `lab_requests` | `status` | `REQUESTED`, `COLLECTED`, `PROCESSING`, `RESULTED`, `VERIFIED`, `RELEASED`, `CANCELLED` |
| `lab_request_items` | `status` | `PENDING`, `RESULTED`, `VERIFIED` |
| `lab_request_items` | `result_flag` | `NORMAL`, `LOW`, `HIGH`, `CRITICAL` |
| `lab_requests` | `priority` | `ROUTINE`, `URGENT`, `STAT` |
| `medicine_batches` | `status` | `ACTIVE`, `QUARANTINED`, `EXPIRED`, `DEPLETED` |
| `stock_movements` | `movement_type` | `PURCHASE_RECEIPT`, `DISPENSE`, `TRANSFER_OUT`, `TRANSFER_IN`, `ADJUSTMENT`, `RETURN`, `EXPIRY_WRITE_OFF` |
| `purchase_orders` | `status` | `DRAFT`, `SUBMITTED`, `APPROVED`, `PARTIALLY_RECEIVED`, `RECEIVED`, `CANCELLED` |
| `stock_transfers` | `status` | `DRAFT`, `REQUESTED`, `APPROVED`, `IN_TRANSIT`, `RECEIVED`, `REJECTED`, `CANCELLED` |
| `invoices` | `status` | `DRAFT`, `ISSUED`, `PARTIALLY_PAID`, `PAID`, `CANCELLED`, `REFUNDED` |
| `payments` | `status` | `COMPLETED`, `VOIDED` |
| `refunds` | `status` | `REQUESTED`, `APPROVED`, `PROCESSED`, `REJECTED` |
| `employees` | `status` | `ACTIVE`, `ON_LEAVE`, `TERMINATED` |
| `attendance` | `status` | `PRESENT`, `ABSENT`, `LATE`, `HALF_DAY`, `LEAVE`, `HOLIDAY` |
| `leave_requests` | `status` | `PENDING`, `APPROVED`, `REJECTED`, `CANCELLED` |
| `notifications` | `status` | `PENDING`, `SENT`, `FAILED` |
| `patients` | `status` | `ACTIVE`, `INACTIVE`, `DECEASED` |
| `doctors` | `status` | `ACTIVE`, `INACTIVE`, `ON_LEAVE` |

Transitions are validated in the service, not by a database enum or trigger. A transition that is not listed in the workflow document is rejected with `400 BUSINESS_RULE_VIOLATION`.

---

## 6. Branch isolation model at the data layer

1. **Every business table carries both keys.** `organization_id` prevents cross-tenant joins; `branch_id` is the operational boundary. Both are indexed and have FKs to `organizations`/`branches`.
2. **No composite FK enforces that the branch belongs to the organization.** MySQL would require a composite unique key on `branches (id, organization_id)` and a matching FK on every child. The application enforces the pair at insert time (`branch.organizationId == principal.orgId`), and a consistency check in CI queries for mismatches.
3. **Catalog tables are organization-scoped, not branch-scoped.** `lab_tests`, `medicines`, `suppliers`, `roles` and `permissions` are shared by all branches of one organization (roles and permissions are global). They are readable across branches and writable only under the module's write permission.
4. **`stock_transfers` breaks the single-branch assumption deliberately.** It stores the source branch in `branch_id`/`from_branch_id` and the destination in `to_branch_id`. The source branch is checked on create/approve/ship; the destination branch is checked on receive.
5. **Identity tables are not branch-scoped.** `users`, `roles`, `permissions` and `refresh_tokens` are organization- or global-scoped. A user's branch reach is the assignment set, not a column.
6. **Platform tables may be branch-null.** `notifications`, `documents`, `audit_logs` and `system_settings` allow `branch_id NULL` for organization-level records. Queries filter by the branch set from the principal, and a null branch row is visible only to organization-level roles (`ORGANIZATION_ADMIN`, `SUPER_ADMIN`) or to the owning user.
7. **No database row-level security.** Isolation is application-enforced at the service choke point plus query predicates. A direct SQL client with database credentials bypasses it by definition; production database access is restricted accordingly.

---

## 7. Indexing and constraint conventions

| Concern | Convention |
|---------|------------|
| Tenant lookups | `KEY idx_<table>_branch (branch_id)`, `KEY idx_<table>_org (organization_id)`; composite `(branch_id, status)` or `(branch_id, created_at)` for list screens |
| Business numbers | `UNIQUE (organization_id, <number>)`; patient numbers per organization, batch numbers per branch+medicine |
| Clinical joins | `(patient_id, created_at)`, `(doctor_id, appointment_date)`, `(consultation_id)` |
| Lab worklists | `(branch_id, status, priority, requested_at)` |
| Stock | `(branch_id, medicine_id, expiry_date)`, `(branch_id, occurred_at)` |
| Billing | `(branch_id, status, issue_date)`, `(invoice_id)`, `(patient_id, issue_date)` |
| Audit | `(organization_id, created_at)`, `(branch_id, created_at)`, `(entity_type, entity_id)`, `(action, created_at)` |
| Soft delete | Filtered in queries (`deleted_at IS NULL`); no partial indexes in MySQL, so the column is part of the relevant composite index when needed |
| FKs | `RESTRICT` for clinical/financial parents, `CASCADE` only for join tables (`user_roles`, `role_permissions`) and `refresh_tokens` when a user is deleted |
| Charset | `utf8mb4` / `utf8mb4_unicode_ci` on every table |

No table uses database triggers, stored procedures or generated columns for business logic. The only database-side derivation is `v_inventory_stock`, which is a read convenience, not a write path.
