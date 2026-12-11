# Business workflows

Numbered, executable flows for the five cross-module journeys. Every step names
the exact tables it writes and the exact status transition it performs.
Status values below are the **code enums** (`@Enumerated(EnumType.STRING)`);
where [`database-erd.md`](database-erd.md) §5 names a value the code does not
use, the code value wins and the difference is flagged inline.

Conventions that apply to every workflow:

- Every business row carries `organization_id` + `branch_id`; every service
  entry point calls `SecurityUtils.assertBranchAccess(branchId)` (and
  `assertOrganizationAccess` where an organization id is taken from the row)
  before reading or writing. `SUPER_ADMIN` bypasses the branch check; it does
  **not** bypass the organization check in `assertOrganizationAccess` — in
  practice that method also short-circuits for `SUPER_ADMIN`.
- Money is `DECIMAL(12,2)` (`BigDecimal`); timestamps are UTC `Instant`s.
- Every mutation writes an `audit_logs` row in the same transaction.
- An unlisted transition is rejected (`400`/`409`), never silently coerced.
- Pharmacy dispensing, inventory and billing currently have **services but no
  HTTP controllers** (no `*Controller` exists under `pharmacy/`, `inventory/`
  or `billing/`). Steps in those lanes name the service transaction; they
  become HTTP steps when the controllers land. Permissions such as
  `PHARMACY_DISPENSE`, `INVENTORY_*` and `BILLING_*` are seeded and granted
  to roles, but are not yet enforced by any endpoint.

---

## (a) Patient visit: register → appointment → check-in → consultation → prescription → dispense → invoice → payment

### A1. Register the patient (reception)

1. Caller holds `PATIENT_WRITE` (`RECEPTIONIST`, `BRANCH_ADMIN`; `SUPER_ADMIN`
   passes). Branch access is asserted for the requested `branch_id`.
2. `PatientService.create` loads the branch, asserts the branch belongs to
   the caller's organization, and allocates `patient_number` as
   `P-<branchCode>-<6-digit sequence>` (e.g. `P-BR-NORTH-000001`), retrying
   on collision (`409` if allocation exhausts).
3. Writes `patients` (`active=1`) with demographics, then `patient_identifiers`
   (one row per type/value). A duplicate identifier **at the same branch** is
   a `409`; a duplicate inside the same request is a `400`.
4. Audit: `PATIENT_CREATED`. A patient can never be moved to another branch
   afterwards — `update` with a different `branch_id` is a `400`; register a
   new record at the new branch instead (org-wide lookup is the
   `PATIENT_READ_ORG_WIDE` endpoint, `GET /patients/lookup`).

Tables: `patients`, `patient_identifiers`, `audit_logs`.
Status: `patients.active` boolean (ERD's `ACTIVE/INACTIVE/DECEASED` enum is
not what the entity stores — it stores `active`).

### A2. Book the appointment (reception / doctor)

1. Caller holds `APPOINTMENT_WRITE`. The service asserts branch access, then
   validates: patient belongs to the branch and is active; doctor belongs to
   the branch and is accepting appointments; department (if any) belongs to
   the branch; `end_time > start_time` (end is derived from
   `doctors.slot_minutes`); slot is not in the past.
2. Double-booking is rejected inside the write transaction: another
   appointment for the same doctor + date + start time in a *blocking* status
   (`SCHEDULED`, `CONFIRMED`, `CHECKED_IN`, `IN_PROGRESS`) → `409
   DOUBLE_BOOKING`.
3. Writes `appointments` with `status = SCHEDULED`.

Tables: `appointments`, `audit_logs` (`APPOINTMENT_CREATED`).

### A3. Confirm and check in (reception)

Appointment transitions are enforced by `AppointmentStatus.canTransitionTo`
— there is **no** direct `SCHEDULED → CHECKED_IN` edge:

```
SCHEDULED → CONFIRMED → CHECKED_IN → IN_PROGRESS → COMPLETED
   └──────────┴─────────────┴─────────────┴───→ CANCELLED | NO_SHOW   (from any non-terminal state)
COMPLETED | CANCELLED | NO_SHOW  = terminal, frozen
```

1. `SCHEDULED → CONFIRMED`: patient confirms attendance.
2. `CONFIRMED → CHECKED_IN`: front desk checks the patient in.
3. `CHECKED_IN → IN_PROGRESS`: doctor starts the encounter.
4. `IN_PROGRESS → COMPLETED`: encounter ends (normally once the consultation
   is finalized; the service does not hard-link the two — see A4).
5. `CANCELLED` / `NO_SHOW` are reachable from every non-terminal state.
   Rescheduling a terminal appointment is a `400`.

Tables: `appointments` (`status`), `audit_logs` (`APPOINTMENT_STATUS_CHANGED`
with `from -> to` detail). Note: the ERD lists `IN_CONSULTATION`; the code
enum value is `IN_PROGRESS`.

### A4. Consultation: draft → finalized (doctor)

1. Caller holds `CONSULTATION_WRITE`. Creating for *another* doctor requires
   a clinical-admin role (`SUPER_ADMIN` / `ORGANIZATION_ADMIN` /
   `BRANCH_ADMIN`); otherwise denied.
2. `ConsultationService.create` writes `consultations` with
   `status = DRAFT` (+ optional `diagnoses` rows copied from the request).
3. Editing (`update`) is allowed **only** in `DRAFT`; any update after that
   is `409 IMMUTABLE_RECORD`.
4. `finalize` stamps `status = FINALIZED`, `finalized_at`, `finalized_by`.
   Finalizing a non-draft is a `409`.
5. Corrections after finalization use `amend`: a **new** `consultations` row
   is written with `status = AMENDED`, `amended_from_id` → original,
   `amendment_reason` mandatory, diagnoses copied; the original row is never
   mutated. Amending a draft is a `400` (finalize first).

Tables: `consultations`, `diagnoses`, `audit_logs`.
Transitions: `DRAFT → FINALIZED`; `FINALIZED → AMENDED` (new row, not an
in-place change). Lab orders and prescriptions below may reference the
consultation id from either state.

### A5. Prescription: draft → issued (doctor)

1. `PrescriptionService.create` (under `CONSULTATION_WRITE`) loads the
   consultation, asserts branch access, and writes `prescriptions` with
   `status = DRAFT` plus its `prescription_items` (medicine, dosage,
   frequency, duration, `quantity_prescribed`).
2. Item edits are allowed only while `DRAFT` (`409 IMMUTABLE_RECORD` after).
3. `issue` (only from `DRAFT`, else `409`) sets `status = ISSUED`,
   `issued_at = now`. The prescription now appears in the pharmacy pending
   queue: `GET /prescriptions/pending-dispense?branchId=…` returns `ISSUED`
   and `PARTIALLY_DISPENSED` rows oldest-first.
4. `cancel` is allowed from `DRAFT`/`ISSUED` with a reason appended to notes;
   once dispensing has started (`PARTIALLY_DISPENSED`/`DISPENSED`) or the row
   is already `CANCELLED`, cancel is a `409`.

Tables: `prescriptions`, `prescription_items`, `audit_logs`.
Transitions: `DRAFT → ISSUED → CANCELLED`; `ISSUED → PARTIALLY_DISPENSED →
DISPENSED` exist as enum values and are the intended dispensing states — see
the gap flagged in (c) step 6.

### A6. Pharmacy dispensing

See workflow (c) for the full transaction. In the visit chain it consumes
the `ISSUED` prescription from A5 and produces `dispensings` +
`dispensing_items` + negative `DISPENSING` rows in `stock_movements`,
decrementing `medicine_batches.quantity_on_hand` per batch.

### A7. Invoice (accounts / reception / pharmacist)

1. `InvoiceService.create` (billing service; no controller yet) asserts
   branch access, validates at least one line item, every line has an
   `item_type` (`CONSULTATION`, `LAB`, `PHARMACY`, `PROCEDURE`, `OTHER` per
   ERD; the entity enum is `InvoiceItemType`) and a description, quantity ≥ 1,
   unit price ≥ 0. Discount requires `BILLING_DISCOUNT` and may not exceed
   the subtotal; tax rate must be 0–100.
2. Writes `invoices` with a branch-scoped `invoice_number` from
   `BillingNumberGenerator`, `invoices.status = UNPAID` (there is no `DRAFT`
   invoice in code — an invoice is born issued: `issued_at = now`,
   `amount_paid = 0`), and `invoice_items` with `line_total` per line.
   `reference_id` on each item points at the consultation / lab request /
   dispensing that earned the charge.
3. Discount changes are allowed only while `UNPAID` **and** no payment exists
   (`409` otherwise); discounting to a zero total flips the invoice straight
   to `PAID`.

Tables: `invoices`, `invoice_items`, `billing_number_sequences`, `audit_logs`.
Transitions: `UNPAID → PARTIALLY_PAID → PAID`; `UNPAID/PARTIALLY_PAID → CANCELLED`
(only with `amount_paid = 0`, reason mandatory); refund path in A8.

### A8. Payment and refund (accounts)

1. `PaymentService.recordPayment` takes a **pessimistic row lock** on the
   invoice (`InvoiceRepository.findByIdForUpdate`, `PESSIMISTIC_WRITE`).
   Rejected inside the lock: cancelled invoice (`409`), amount ≤ 0 (`400`),
   already fully paid (`409`), amount > outstanding balance (`400`).
2. Writes `payments` (`COMPLETED` is the implicit state — the entity has no
   status column; method ∈ `CASH|CARD|UPI|BANK_TRANSFER|OTHER`, unique
   `receipt_number`) and, in the **same transaction**, updates
   `invoices.amount_paid`, recomputes the balance, and sets
   `status = PAID` (balance 0) or `PARTIALLY_PAID`.
3. Refunds (`PaymentService.refund`, `BILLING_REFUND`): amount must be > 0
   and ≤ `amount_paid`; the payment must belong to the invoice. Writes
   `refunds`, decrements `amount_paid`, and sets the invoice to `REFUNDED`
   (paid back to zero), `PAID` (still fully settled) or `PARTIALLY_PAID`.
4. Money rows are never deleted or edited; a cancelled invoice keeps its
   items, a refund keeps the original payment.

Tables: `payments`, `refunds`, `invoices`, `audit_logs` (`PAYMENT_RECORDED`,
`REFUND_RECORDED`).

### Visit-chain status summary

| Row | Path |
|---|---|
| `appointments.status` | `SCHEDULED → CONFIRMED → CHECKED_IN → IN_PROGRESS → COMPLETED`; `CANCELLED`/`NO_SHOW` from any non-terminal |
| `consultations.status` | `DRAFT → FINALIZED`; amendment = new `AMENDED` row pointing back |
| `prescriptions.status` | `DRAFT → ISSUED → (PARTIALLY_DISPENSED → DISPENSED)`; `CANCELLED` before dispensing starts |
| `invoices.status` | born `UNPAID` → `PARTIALLY_PAID → PAID`; `→ CANCELLED` (unpaid only); `→ REFUNDED` (fully refunded) |

---

## (b) Laboratory: request → collect → results → complete → verify → release

Single enum (`LabStatus`) drives both the header (`lab_requests.status`) and
each line (`lab_request_items.status`); the header is the lifecycle of record.

```
REQUESTED → SAMPLE_COLLECTED → PROCESSING → COMPLETED → VERIFIED → RELEASED
    └──────────────┴──────────────┴────────────→ CANCELLED (any non-terminal state)
RELEASED, CANCELLED = terminal.  VERIFIED, RELEASED = "reported" (results immutable).
```

1. **Request** (`POST /api/v1/lab/requests`, `LAB_WRITE`).
   `LabRequestService.create` asserts branch access and takes a row lock on
   the branch (`lockBranch`) to serialize request-number allocation
   (`LAB-<branchCode>-<yyyymmdd>-<seq>`). Every test id must exist, belong to
   the caller's organization, be active, and (if the catalog row is
   branch-scoped) be available at this branch. Writes one `lab_requests` row
   (`status = REQUESTED`, `requested_at = now`, optional `consultation_id` /
   `doctor_id`) and one `lab_request_items` row per test
   (`status = REQUESTED`, `reference_range` copied from the catalog).
   Audit `LAB_REQUEST_CREATED`.

2. **Assign (optional, before processing)** (`POST …/requests/{id}/assign`,
   `LAB_WRITE`). The technician must be enabled, in the same organization,
   and a member of the request's branch (home branch or active assignment).
   A technician-only caller (`LAB_TECHNICIAN` without `LAB_MANAGER` /
   `LAB_VERIFY`) may only claim requests for themselves, and only if
   unassigned. Sets `lab_requests.assigned_technician_id`; no status change.
   Terminal requests cannot be assigned.

3. **Collect** (`POST …/requests/{id}/collect-sample`, `LAB_WRITE`).
   `REQUESTED → SAMPLE_COLLECTED`, stamps `sample_collected_at`. From any
   other status → `400` invalid transition. Technician-scope guard applies
   (step 6).

4. **Enter results** (`POST …/requests/{id}/enter-results`, `LAB_WRITE`).
   Allowed only from `SAMPLE_COLLECTED` or `PROCESSING`; from `VERIFIED` /
   `RELEASED` → `409 IMMUTABLE_RECORD`. Each submitted line must belong to
   this request; it sets `result_value`, `result_unit`, optional
   `reference_range` override, `result_flag` (`NORMAL|LOW|HIGH|CRITICAL` —
   entity enum `LabItemFlag`), `result_entered_by/at`, and the **item**
   status to `COMPLETED`. If the header was `SAMPLE_COLLECTED` it advances
   to `PROCESSING` (repeat entries while `PROCESSING` overwrite the flagged
   lines). Result files/scans attach via `lab_result_attachments` →
   `documents`; bytes never live in these tables.

5. **Complete** (`POST …/requests/{id}/complete`, `LAB_WRITE`).
   `PROCESSING → COMPLETED`, stamps `completed_at`. Guard: at least one
   item, and **every** item has a non-blank `result_value`, else `400`
   naming how many are still missing.

6. **Verify** (`POST …/requests/{id}/verify`, `LAB_VERIFY` — checked in the
   service as well as `@PreAuthorize`). `COMPLETED → VERIFIED`, stamps
   `verified_at` / `verified_by`. A `LAB_TECHNICIAN` cannot verify: the
   permission is only on `LAB_MANAGER`, `BRANCH_ADMIN` and `SUPER_ADMIN`.

7. **Release** (`POST …/requests/{id}/release`, `LAB_RELEASE`).
   `VERIFIED → RELEASED`, stamps `released_at` / `released_by`. Only now is
   the result part of the released patient history
   (`GET /lab/patients/{id}/history` returns `VERIFIED` + `RELEASED`).

8. **Cancel** (`POST …/requests/{id}/cancel`, `LAB_WRITE`): from any
   non-terminal status; header and all items → `CANCELLED`, reason appended
   to `notes`.

Technician scope (steps 3–5, 8): a technician-only principal may act only on
a request already assigned to them; unassigned or someone else's →
`403`. Managers/admins are not so restricted.

Tables: `lab_requests`, `lab_request_items`, `lab_result_attachments`,
`documents` (metadata), `audit_logs`. Catalog: `lab_tests` (organization
scoped; mutations under `LAB_WRITE` via `/api/v1/lab/tests`).

---

## (c) Pharmacy dispensing rules

`DispensingService.dispense` is one `@Transactional` unit — quantities,
dispensing header/items, ledger rows and the audit row commit or roll back
together. There is no HTTP controller for it yet; the rules below are the
service contract the controller must expose unchanged.

1. **Branch and prescription guards.** `assertBranchAccess(branchId)`; the
   branch must belong to the caller's organization. If a dispensing already
   exists for the prescription → `409 "Prescription already dispensed"`:
   dispensing is **one-shot per prescription** in current code.
2. **Deterministic locking.** Request lines are sorted by `batchId` first,
   then each batch is loaded with `findByIdForUpdate`
   (`@Lock(PESSIMISTIC_WRITE)` on `MedicineBatchRepository`) so concurrent
   dispensings cannot deadlock by grabbing batches in opposite orders, and
   cannot oversell the same units.
3. **Per-line invariants, re-checked inside the lock:** batch belongs to the
   dispensing branch (`400`); batch contains the requested medicine (`400`);
   batch is not expired — `expiry_date` must be **strictly after** today
   (`400`, expiry day itself is not dispensable); `quantity_on_hand >=
   requested` (`409 INSUFFICIENT_STOCK` with requested/available numbers).
4. **Batch selection is explicit, not automatic FEFO.** The caller names the
   `batchId` per line (the pharmacist picks the lot handed to the patient).
   FEFO ordering (`expiry_date ASC, id ASC` in `findByBranchAndMedicine`) is
   the order batches are *listed* in, and is what automatic selection uses
   in transfers/adjustments (see (d)) — dispensing itself never silently
   substitutes a different batch than the one requested.
5. **Writes, in order:** decrement each `medicine_batches.quantity_on_hand`;
   insert `dispensings` (`prescription_id`, `patient_id`, `pharmacist_id` =
   caller, `dispensed_at`, `total_amount` = Σ `selling_price × qty` at
   scale 2 `HALF_UP`); insert one `dispensing_items` row per line
   (`unit_price` snapshot from the batch, `line_total`); append one
   `stock_movements` row per line via `InventoryService.recordMovement`
   (type `DISPENSING`, signed `-qty`, reference `DISPENSING/<dispensingId>`).
   Audit `DISPENSING_RECORDED`.
6. **Known gap vs the ERD:** `dispense` does **not** update
   `prescriptions.status` (`ISSUED → DISPENSED`) or
   `prescription_items.quantity_dispensed`, although the ERD describes both.
   Until that is wired, the dispensing record in `dispensings` is the source
   of truth for "dispensed", the `existsByPrescriptionId` check is the
   idempotency guard, and `pending-dispense` may keep listing an
   already-dispensed prescription. Partial dispensing is therefore not
   representable today — a prescription is dispensed once, in full, or not
   at all.
7. **Alerts:** `stockAlerts(branchId)` reports low stock
   (`SUM(quantity_on_hand) <= medicines.reorder_level`, active medicines
   only) and batches expiring within 60 days (`findExpiringBefore(branch,
   today+60)`, ordered FEFO). These are reads over `medicine_batches` +
   `medicines`; the derived `v_inventory_stock` view exposes the same
   aggregates.

Tables: `dispensings`, `dispensing_items`, `medicine_batches`,
`stock_movements`, `audit_logs`. Prices snapshot onto the dispensing item —
later price edits never rewrite history.

---

## (d) Inventory transfer: request → approve → dispatch → receive

`StockTransferService` (service-only today; no controller). Stock never
moves without a compensating `stock_movements` pair, and every quantity
change goes through `InventoryService.recordMovement` inside the caller's
transaction — the ledger is append-only; `quantity_on_hand` is the fast
counter it explains.

```
REQUESTED → APPROVED → DISPATCHED → RECEIVED
    └──────→ REJECTED (from REQUESTED or APPROVED, destination branch)
CANCELLED exists in the enum; no service method sets it today.
```

1. **Request** (`create`, source-branch user with inventory write):
   `assertBranchAccess(fromBranchId)`; both branches must exist, belong to
   the caller's organization, and differ (`400` same-branch). Writes
   `stock_transfers` (`status = REQUESTED`, `requested_by` = caller,
   `transfer_number = TR-%05d` allocated per organization) and one
   `stock_transfer_items` row per line (`medicine_id`, optional `batch_id`,
   `quantity`). An explicit batch must belong to the source branch and hold
   that medicine (`400`).
   Tables: `stock_transfers`, `stock_transfer_items`. Audit
   `STOCK_TRANSFER_CREATED`.
2. **Approve** (`approve`, destination branch): the transfer row is loaded
   with `findByIdForUpdate` (`PESSIMISTIC_WRITE`), the caller must have
   access to the **to**-branch, and status must be `REQUESTED` (`409`
   otherwise). Sets `status = APPROVED`, `approved_by` = caller. Separated
   duty: the branch that asked cannot approve its own request unless it also
   holds the destination — access is checked per side.
3. **Dispatch** (`dispatch`, source branch): load-for-update; status must be
   `APPROVED`. Per line, under the batch pessimistic lock:
   - explicit batch: re-validate branch + medicine + not expired
     (`expiry_date` strictly after today) + sufficient on-hand;
   - no batch on the line: **FEFO auto-select** — candidates from
     `findByBranchAndMedicine` (ordered `expiry_date ASC, id ASC`), first
     non-expired batch holding the **full** line quantity (no split across
     batches; failure → `409 INSUFFICIENT_STOCK`), then re-loaded for update.
   Decrements source `medicine_batches.quantity_on_hand`, stamps the chosen
   batch onto the item, and appends `TRANSFER_OUT` (`-qty`,
   `STOCK_TRANSFER/<id>`) to `stock_movements` at the source branch. Finally
   sets `status = DISPATCHED`, `dispatched_at = now`. Any failed line rolls
   back the whole dispatch.
4. **Receive** (`receive`, destination branch): load-for-update; status must
   be `DISPATCHED`. Per line: the dispatched source batch is read (its
   number/expiry/prices are the template), and the destination batch is
   found by `(branch, medicine, batch_number)` or created as a copy
   (same batch number, expiry, purchase/selling price, `quantity_on_hand`
   starts 0) — then locked `findByIdForUpdate`, incremented by the line
   quantity, and a `TRANSFER_IN` (`+qty`) movement is appended at the
   destination. Sets `status = RECEIVED`, `received_at = now`.
   Conservation: source decrements and destination increments are equal, so
   organization stock is unchanged; the pair of ledger rows is the proof.
5. **Reject** (`reject`, destination branch, from `REQUESTED` or `APPROVED`
   only): `status = REJECTED`; optional reason is appended to `notes`
   (capped 1000 chars). No stock has moved yet, so no movements are written.

**Pessimistic locking summary:** transfer header (`StockTransferRepository
.findByIdForUpdate`), every touched batch (`MedicineBatchRepository.
findByIdForUpdate` — dispensing, dispatch, receive, adjustments), and the
invoice on payment/refund/cancel (`InvoiceRepository.findByIdForUpdate`) use
`PESSIMISTIC_WRITE`. Dispensing additionally sorts lines by `batchId` before
locking to keep concurrent transactions deadlock-free. Lock waits are
bounded by the datasource timeout (`connection-timeout: 20000`); a lock
timeout surfaces as a transaction failure and the caller retries the whole
operation — partial movements never commit.

Related (same ledger, not transfer-specific): `InventoryService.adjust`
(manual correction: non-zero delta, never negative result, batch FEFO-first
when not named, `ADJUSTMENT` movement + `INVENTORY_ADJUSTED` audit) and
purchase receipt (`PURCHASE_RECEIPT` movements top up `medicine_batches`).

Tables: `stock_transfers`, `stock_transfer_items`, `medicine_batches`,
`stock_movements`, `audit_logs`. `branch_id` on a transfer row is the
**source** branch (mirrors `from_branch_id`); `to_branch_id` is the
destination. Movement types in code: `PURCHASE_RECEIPT`, `DISPENSING`,
`ADJUSTMENT`, `TRANSFER_OUT`, `TRANSFER_IN`, `RETURN` (ERD also lists
`DISPENSE`/`EXPIRY_WRITE_OFF` — not enum values in code).

---

## (e) Branch/user onboarding by `SUPER_ADMIN`

Actors and gates: organization creation is **super-admin only in the
service** (`OrganizationService.create` denies non-`SUPER_ADMIN` even with
`ORG_WRITE`); branch creation needs `BRANCH_WRITE` +
`assertOrganizationAccess(orgId)` (a `SUPER_ADMIN` passes the organization
check for any org); user creation needs `USER_WRITE`. `SUPER_ADMIN` holds
all 46 permissions, so one seeded super admin can run the whole sequence.
Assigning the `SUPER_ADMIN` role itself, and any access to a super-admin
account, additionally requires the caller to already be a super admin
(`UserService.resolveRoles` / `assertManageable`).

1. **Log in as super admin** (`superadmin@mederp.dev` in dev). Confirm
   `GET /api/v1/organizations` returns all organizations (super admins are
   not org-filtered) and pick a globally unique org `code` (upper-cased;
   duplicate → `409`).
2. **Create the organization** (`POST /api/v1/organizations`, `ORG_WRITE` +
   super-admin service check): name, legal name, contacts, address,
   `currency` (default `USD`), `timezone` (default `UTC`), `active = true`.
   Writes `organizations`; audit `ORGANIZATION_CREATED`.
3. **Create the first branch** (`POST /api/v1/branches`, `BRANCH_WRITE`):
   pass the new `organizationId` explicitly, unique `code` per org
   (duplicate → `409`), name/address/city/timezone. Writes `branches`
   (`active = true`); audit `BRANCH_CREATED`. The last active branch of an
   org cannot be deactivated (`400` in `changeStatus`) — keep ≥ 1 active.
4. **Create departments** (`POST /api/v1/branches/{branchId}/departments`,
   `DEPARTMENT_WRITE`): clinical and administrative departments under the new
   branch. Writes `departments` (unique `code` per branch).
5. **Create the organization admin user** (`POST /api/v1/users`,
   `USER_WRITE`): email unique globally (duplicate → `409`
   `Email is already registered`), roles ≥ 1 and all known (unknown code →
   `400`; `SUPER_ADMIN` code → only a super-admin caller may assign),
   password per create policy (8–72 chars). The service sets
   `must_change_password = true`, `enabled = true`, BCrypt-hashes the
   password, and writes `user_branch_assignments` for every requested
   branch (`active = true`, `assignment_role` = alphabetically first role
   code — informational only; permissions are user-global, branch reach is
   the assignment set plus `home_branch_id`). Audit `USER_CREATED`.
   **Known gap:** `UserService.create` takes the organization from the
   **caller's** principal, not from the request. A super admin whose own
   account sits in org A who onboards an admin for new org B via this
   endpoint creates that user in org A. Until the endpoint accepts an
   organization id (super-admin only), cross-organization user bootstrap
   needs that code change or direct database provisioning — do not work
   around it by assigning the user to org B's branches, which
   `resolveBranch` rejects for a non-super-admin org mismatch. Branch
   creation (step 3) has no such gap: it accepts `organizationId` and the
   super-admin organization bypass applies.
6. **Branch-scoped staff:** create each user the same way with
   `homeBranchId` = the branch and `branchIds` containing it (the home
   branch is implicitly added to the principal's branch set at login; an
   explicit assignment row is still written). A user with no home branch and
   no active assignments can authenticate but every branch-scoped write
   fails `403` ("No branch assigned to your account") and branch-filtered
   reads return empty — always set at least one.
7. **Hand over and verify:** the new admin logs in, is forced through the
   password-change prompt (`must_change_password` is advisory in current
   code — no endpoint is blocked while it is set, see
   [`authentication-and-authorization.md`](authentication-and-authorization.md) §5.2),
   and confirms `GET /api/v1/branches/accessible` lists exactly the intended
   branches. Later adjustments: `PUT /users/{id}/roles` (role set replaced;
   effective next request — authorities are rebuilt from the DB per
   request), `PUT /users/{id}/branches` (assignment set replaced; removed
   branches are deactivated, not deleted), `PATCH /users/{id}/status`
   (disable revokes all refresh tokens immediately; self-disable → `400`).

Tables: `organizations`, `branches`, `departments`, `users`, `user_roles`,
`user_branch_assignments`, `audit_logs` (refresh tokens revoked on disable).

---

## Cross-workflow invariants (test these, in this order)

1. Cross-branch read/write by id → `403 BRANCH_ACCESS_DENIED`; cross-org →
   `403 ORGANIZATION_ACCESS_DENIED`; missing permission → `403` before the
   service runs.
2. Every status value outside the graphs above is rejected; terminal states
   (`COMPLETED/CANCELLED/NO_SHOW`, `RELEASED/CANCELLED`, finalized
   consultations, cancelled invoices) never move again.
3. Stock: `stock_movements` is append-only and signed; for any batch,
   `quantity_on_hand` equals the opening quantity plus Σ deltas. No path
   writes a negative on-hand.
4. Money: `invoices.amount_paid` changes only inside the payment/refund
   transaction under the invoice row lock; overpayment and over-refund are
   rejected, never clamped.
5. Clinical/financial rows are never deleted; corrections are new rows
   (amended consultation, refund) with audit, not edits.
