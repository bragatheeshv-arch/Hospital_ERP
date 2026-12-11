# System Architecture — Centralized Multi-Branch Medical ERP

**Stack:** Spring Boot 3.5.6 / Java 17 / MySQL 8 / Flyway / Spring Security + JWT / React 18 + Vite + TypeScript.
**Shape:** modular monolith. One deployable backend, one SPA, one relational database. Modules are package boundaries, not services.

This document describes the assembled system. The compile contract is [`build-contract.md`](build-contract.md); where the two disagree, the contract wins and this document is corrected. The core kernel (`V1__core_schema.sql`, auth, RBAC, branch guard, audit) is in place; each feature lane adds its assigned migration (`V3`–`V9`) and dev seeder. `V2` is reserved and unused.

---

## 1. Module map

The backend has **20 modules**. They expose **22 API route roots** because two modules expose a second root: `role` also owns `/permissions`, and `consultation` also owns `/prescriptions`.

| # | Module | Package | API root(s) | Responsibility | Tables owned | Migration |
|---|--------|---------|-------------|----------------|--------------|-----------|
| 1 | Auth | `com.medicalerp.auth` | `/api/v1/auth` | Login, refresh, logout, session, password change | `refresh_tokens` | V1 |
| 2 | Organization | `com.medicalerp.organization` | `/api/v1/organizations` | Tenant root, legal profile, currency, timezone | `organizations` | V1 |
| 3 | Branch | `com.medicalerp.branch` | `/api/v1/branches` | Branch registry, activation, contact profile | `branches` | V1 |
| 4 | Department | `com.medicalerp.department` | `/api/v1/departments` | Departments inside a branch, department kind | `departments` | V1 |
| 5 | User | `com.medicalerp.user` | `/api/v1/users` | Staff accounts, role links, branch assignments | `users`, `user_roles`, `user_branch_assignments` | V1 |
| 6 | Role | `com.medicalerp.role` | `/api/v1/roles`, `/api/v1/permissions` | RBAC catalog, role→permission mapping | `roles`, `permissions`, `role_permissions` | V1 |
| 7 | Settings | `com.medicalerp.settings` | `/api/v1/settings` | Organization-scoped key/value configuration | `system_settings` | V1 |
| 8 | Audit | `com.medicalerp.common.audit` | `/api/v1/audit-logs` | Append-only audit write path and query | `audit_logs` | V1 |
| 9 | Patient | `com.medicalerp.patient` | `/api/v1/patients` | Registration, identifiers, demographics, timeline | `patients`, `patient_identifiers` | V3 |
| 10 | Doctor | `com.medicalerp.doctor` | `/api/v1/doctors` | Doctor profiles, specialty, license, slot length, fee | `doctors` | V3 |
| 11 | Appointment | `com.medicalerp.appointment` | `/api/v1/appointments` | Slot search, booking, check-in, status changes | `appointments` | V3 |
| 12 | Consultation | `com.medicalerp.consultation` | `/api/v1/consultations`, `/api/v1/prescriptions` | Encounters, diagnoses, prescriptions | `consultations`, `diagnoses`, `prescriptions`, `prescription_items` | V4 |
| 13 | Laboratory | `com.medicalerp.laboratory` | `/api/v1/lab` | Test catalog, requests, result entry, verify, release | `lab_tests`, `lab_requests`, `lab_request_items`, `lab_result_attachments` | V5 |
| 14 | Pharmacy | `com.medicalerp.pharmacy` | `/api/v1/pharmacy` | Medicine catalog, dispensing queue, dispense | `medicines` | V6 |
| 15 | Inventory | `com.medicalerp.inventory` | `/api/v1/inventory` | Suppliers, batches, stock ledger, purchase orders, transfers | `suppliers`, `medicine_batches`, `stock_movements`, `purchase_orders`, `purchase_order_items`, `stock_transfers`, `stock_transfer_items` | V6 |
| 16 | Billing | `com.medicalerp.billing` | `/api/v1/billing` | Invoices, line items, payments, refunds | `invoices`, `invoice_items`, `payments`, `refunds` | V7 |
| 17 | HR | `com.medicalerp.hr` | `/api/v1/hr` | Employee records, attendance, leave | `employees`, `attendance`, `leave_requests` | V8 |
| 18 | Notification | `com.medicalerp.notification` | `/api/v1/notifications` | Inbox, read state, channel dispatch | `notifications` | V9 |
| 19 | Document | `com.medicalerp.document` | `/api/v1/documents` | Upload, download, metadata, storage SPI | `documents` | V9 |
| 20 | Report | `com.medicalerp.report` | `/api/v1/reports` | Read-only aggregates and CSV export | none — reads other modules' projections | — |

**Pharmacy/inventory boundary.** The lane owns one migration (`V6`) but two modules. `pharmacy` owns the medicine catalog; `inventory` owns batches, the movement ledger, suppliers, purchase orders and transfers. A dispense is a single transaction that calls `InventoryStockService` to decrement batches and append movements, then updates the prescription. Pharmacy never writes `medicine_batches` directly.

**Report boundary.** Reports read projections from module repositories/services and never write. They do not get their own tables.

---

## 2. Container and component view

```mermaid
flowchart TB
    subgraph B["Browser"]
        UI["React 18 + Vite + TypeScript SPA<br/>access token held in memory only"]
    end

    subgraph FE["Container 1 - frontend"]
        NX["nginx :80 / :443<br/>static dist + /api/v1 reverse proxy"]
    end

    subgraph BE["Container 2 - backend (Spring Boot 3.5, Java 17)"]
        F1["CorrelationIdFilter<br/>X-Correlation-Id to MDC"]
        F2["Spring Security chain<br/>JwtAuthenticationFilter"]
        C1["Controllers /api/v1/**<br/>@PreAuthorize"]
        S1["Services<br/>SecurityUtils.assertBranchAccess<br/>@Transactional"]
        R1["Spring Data JPA repositories"]
        A1["AuditService<br/>REQUIRES_NEW"]
        D1["DocumentStorage SPI"]
        N1["NotificationDispatcher<br/>channel providers"]
    end

    subgraph DBX["Container 3 - db"]
        DB[("MySQL 8<br/>Flyway V1, V3..V9")]
        VOL[("documents volume")]
    end

    EXT["SMTP relay / SMS gateway"]

    UI -->|"HTTPS JSON /api/v1"| NX
    NX -->|"proxy_pass"| F1
    F1 --> F2 --> C1 --> S1
    C1 -->|"@PreAuthorize authority check"| S1
    S1 --> R1 --> DB
    S1 --> A1 --> DB
    S1 --> D1 --> VOL
    S1 --> N1
    N1 --> DB
    N1 -.->|"EMAIL / SMS when configured"| EXT
```

The frontend is same-origin in production: nginx serves the SPA and proxies `/api/v1` to the backend. That keeps the refresh cookie host-only and first-party. In development the SPA runs on `http://localhost:5173` and calls `VITE_API_BASE_URL=http://localhost:8080` directly, which is why the backend CORS allowlist exists.

---

## 3. Request flow

Every request follows one path. No controller bypasses it.

1. **Edge.** nginx terminates TLS (production) and forwards `/api/v1/**` to the backend with `X-Forwarded-*`. `server.forward-headers-strategy: framework` makes the container see the original scheme/host.
2. **Correlation.** `CorrelationIdFilter` (`@Order(HIGHEST_PRECEDENCE)`) reads `X-Correlation-Id` when present and ≤128 chars, otherwise generates a UUID. It puts the value in MDC under `correlationId` and echoes it on the response. Every audit row and log line carries it.
3. **Authentication.** `JwtAuthenticationFilter` reads `Authorization: Bearer <token>`, verifies signature, issuer (`medical-erp`) and expiry, then **reloads the user from the database by email** through `AppUserDetailsService`. Role codes, permissions and branch assignments therefore come from current persisted state on every request. A disabled or locked user is not authenticated even with a structurally valid token. Invalid tokens leave the context anonymous; the entry point returns `401 AUTHENTICATION_FAILED`.
4. **Authorization.** Spring Security's `AuthorizationFilter` accepts only authenticated requests except the allowlist (`/auth/login`, `/auth/refresh`, `/auth/logout`, `/actuator/health/**`, `/actuator/info`, `/api-docs/**`, `/swagger-ui/**`). Method security (`@EnableMethodSecurity`) then evaluates `@PreAuthorize("hasAuthority('...')")` on the controller method. Missing authority → `403 ACCESS_DENIED`.
5. **Binding and validation.** The controller receives a request record, not an entity. Jakarta Validation runs before the method body; failures → `400 VALIDATION_FAILED` with `error.fieldErrors`.
6. **Service authorization context.** The service calls `SecurityUtils.currentPrincipal()`, `currentOrgId()`, and `assertBranchAccess(branchId)` before touching data. Organization id always comes from the principal, never from the body. Client-supplied branch ids are validated, never trusted as scope.
7. **Transaction.** `@Transactional` opens at the service boundary. Read paths use `@Transactional(readOnly = true)`. Critical flows (booking, dispense, payment, transfer, result release) re-check invariants inside the transaction after acquiring the rows they depend on.
8. **Persistence.** Spring Data JPA repositories issue tenant-filtered queries. `ddl-auto: validate` means Hibernate never changes the schema; Flyway owns it. Constraint violations are translated to `409 CONFLICT` or a domain error (`INSUFFICIENT_STOCK`, `DOUBLE_BOOKING`).
9. **Audit.** Mutating service methods record an `AuditEntry` through `AuditService`, which writes in `REQUIRES_NEW` so the audit row survives a rollback of the business transaction. Audit failures are logged and never break the business action.
10. **Response.** The controller returns `ApiResponse<T>` (or `ResponseEntity<ApiResponse<T>>` when it must set a header, as login does for `Set-Cookie`). `{ success, data, error, timestamp }` is the only body shape. `PageResponse<T>` is the `data` payload for lists.
11. **Errors.** `GlobalExceptionHandler` maps `ApiException`, validation, authentication and access-denied failures to the same envelope. Stack traces and internal messages never reach the client (`server.error.include-*: never`). Unexpected exceptions log with the correlation id and return `500 INTERNAL_ERROR`.

```mermaid
sequenceDiagram
    autonumber
    participant SPA as React SPA
    participant NX as nginx
    participant F as JwtAuthenticationFilter
    participant C as Controller
    participant S as Service
    participant DB as MySQL

    SPA->>NX: POST /api/v1/appointments (Bearer, JSON)
    NX->>F: proxy
    F->>DB: load user, roles, permissions, branch assignments by email
    F->>C: Authentication(UserPrincipal)
    C->>C: @PreAuthorize APPOINTMENT_WRITE + bean validation
    C->>S: createAppointment(request)
    S->>S: assertBranchAccess(request.branchId)
    S->>DB: BEGIN; lock doctor/date; check slot conflict
    S->>DB: INSERT appointment; INSERT audit_log (REQUIRES_NEW)
    S->>DB: COMMIT
    S-->>C: AppointmentDto
    C-->>SPA: 200 ApiResponse{success:true,data:...}
```

---

## 4. Layering rules

Dependency direction is strictly one-way:

```
controller -> service -> repository -> entity
      |           |
      +--> dto    +--> dto / domain result
```

| Layer | Allowed | Forbidden |
|-------|---------|-----------|
| Controller | Routing, `@Valid`, `@PreAuthorize`, request→service call, `ApiResponse` wrapping | Business rules, repository access, entity in signature, transaction management |
| Service | Authorization context, invariants, transactions, audit, cross-module orchestration, entity→DTO mapping | HTTP types, request/response classes, SQL |
| Repository | Spring Data derived queries, `@Query` projections, tenant filters | Business decisions, permission checks |
| Entity | JPA mapping, lifecycle callbacks, `isLocked()`-style predicates | Serialization to clients, service calls |
| DTO | Records, Jakarta validation on request records, explicit fields | Entities, lazy proxies |
| Common/security | `ApiResponse`, `PageResponse`, `ApiException`, `ErrorCode`, `SecurityUtils`, `AuditService`, `BaseEntity` | Feature logic |

Rules that are enforced in review:

- **DTOs only across the HTTP boundary.** Never return an entity; never accept one. This is also the redaction boundary — `password_hash`, `token_hash` and internal counters simply do not exist in DTOs.
- **Module-to-module calls go through the other module's service interface**, not its repository or entity. The only shared kernel is `com.medicalerp.common` plus `com.medicalerp.security`.
- **No cyclic module dependencies.** Consultation may call Patient/Doctor/Appointment services. Laboratory may call Patient/Consultation/Document. Billing may call Consultation/Laboratory/Pharmacy. Report may read all. None of those call back into Report.
- **Transaction boundary is the service method.** A public service method that mutates is `@Transactional`; a private helper is not. Cross-module calls in a critical flow join the caller's transaction (`REQUIRED`).
- **Money** is `BigDecimal` with `precision = 12, scale = 2`. **Instants** are `Instant`, persisted UTC (`hibernate.jdbc.time_zone: UTC`). **Dates** are `LocalDate`; **times** are `LocalTime`.
- **Enums** are `@Enumerated(EnumType.STRING)` in `VARCHAR(40)`; the database stores the constant name, never an ordinal.
- **Soft delete** is used only where history is not financial, clinical or audit. Money, clinical records and audit rows are never deleted; they change status or are superseded.
- **Every mutating endpoint records an audit action** using a constant from `AuditActions`; free-text action names are rejected in review.

---

## 5. Authentication chain

```mermaid
sequenceDiagram
    autonumber
    participant SPA
    participant API as AuthController
    participant SVC as AuthService
    participant DB as MySQL
    participant JWT as JwtService

    SPA->>API: POST /auth/login {email,password}
    API->>SVC: login()
    SVC->>DB: find user by email
    SVC->>SVC: locked? BCrypt matches? enabled?
    SVC->>DB: reset counters, last_login_at
    SVC->>DB: INSERT refresh_tokens (SHA-256 hash, 7d)
    SVC->>JWT: issue access token (HS256, 15m)
    SVC-->>API: LoginResult{accessToken, refreshToken}
    API-->>SPA: 200 + Set-Cookie merp_refresh (HttpOnly)
    Note over SPA: access token kept in memory, never localStorage
    SPA->>API: POST /auth/refresh (cookie)
    API->>SVC: refresh(raw)
    SVC->>DB: find by hash; active?
    SVC->>DB: revoke old row, insert rotated row
    SVC-->>SPA: new access token + rotated cookie
```

Details are specified in [`authentication-and-authorization.md`](authentication-and-authorization.md). Architecture-relevant points:

- **Access token** = signed JWT, HS256, issuer `medical-erp`, claims `sub` (email), `uid`, `org`, `roles`, `iat`, `exp`; TTL 15 minutes. It carries identity, not authority: permissions are resolved from the database per request.
- **Refresh token** = 64 random bytes, base64url (86 chars), opaque. Only its SHA-256 hex digest is stored. TTL 7 days. Sent as `merp_refresh`, `HttpOnly`, `Path=/api/v1/auth`, `SameSite=Lax` (configurable), `Secure` in production.
- **Rotation and reuse detection.** Every refresh revokes the presented row and issues a new one. Presenting a revoked or expired token revokes every active refresh token for that user and returns `401 TOKEN_EXPIRED`.
- **Lockout.** Five consecutive bad passwords set `locked_until = now + 15m` and reset the counter. A locked account gets `423 ACCOUNT_LOCKED` before the password is checked.
- **Password change** verifies the current password, rejects reuse, re-hashes with BCrypt cost 12, clears `must_change_password`, and revokes all refresh tokens. Already-issued access tokens remain valid until their 15-minute expiry — see the security document.

---

## 6. Branch isolation enforcement points

Branch isolation is enforced in five places. Any one of them failing is a defect; the service choke point is the one that must never be skipped.

| Point | Mechanism | What it stops |
|-------|-----------|---------------|
| E1 — principal construction | `UserPrincipal` builds `branchIds` from active `user_branch_assignments` plus `home_branch_id`; `canAccessBranch` is the only predicate | Spoofing scope through a request field or JWT claim |
| E2 — request binding | `branchId` in a request body/query is an **input to validate**, not a scope to apply | Client widening its own scope |
| E3 — service choke point | `SecurityUtils.assertBranchAccess(branchId)` at the top of every branch-scoped service method; after loading an entity, assert on `entity.getBranchId()` again | ID probing across branches (read, update, delete) |
| E4 — repository queries | Every branch-scoped query filters `organization_id = :orgId AND branch_id = :branchId`; list endpoints derive the branch set from the principal | Accidental cross-branch rows in lists and aggregates |
| E5 — database | `organization_id` and `branch_id` are `NOT NULL` FKs with indexes on every business table; unique business numbers are scoped by organization | Orphan rows and duplicate numbers across tenants |

`assertOrganizationAccess(orgId)` is the parallel guard for organization-scoped operations. It returns for `SUPER_ADMIN` and otherwise requires equality with the principal's organization.

The full rule set, the SUPER_ADMIN exception, what is deliberately not branch-scoped, and the test matrix are in [`branch-data-isolation.md`](branch-data-isolation.md).

---

## 7. Storage abstraction

Documents (patient files, lab attachments, scanned consents) are never served from a public directory and never stored as BLOBs in MySQL.

```
DocumentController
    -> DocumentService (metadata, authorization, SHA-256, type/size checks)
        -> DocumentRepository (documents table)
        -> DocumentStorage (SPI)
             -> LocalDocumentStorage   app.documents.storage-root (default)
             -> S3DocumentStorage      S3-compatible endpoint + bucket (production option)
```

`DocumentStorage` contract:

| Operation | Semantics |
|-----------|-----------|
| `store(key, stream, contentType)` | Writes the object, returns the byte count; key is a server-generated UUID path, never the user filename |
| `open(key)` | Returns a stream; missing object → `NOT_FOUND` |
| `delete(key)` | Idempotent; metadata is soft-deleted, the object is removed by the retention job |
| `exists(key)` | Used by integrity checks |

Rules:

- **Storage key** = `<orgId>/<yyyy>/<MM>/<uuid>` with the original filename kept only in `documents.file_name`. Path traversal is impossible because user input never becomes a path segment.
- **Validation** happens before storage: `app.documents.max-size-bytes` (20 MB) and `app.documents.allowed-content-types` (`application/pdf,image/png,image/jpeg,image/webp,text/plain`). `MaxUploadSizeExceededException` maps to `413 FILE_TOO_LARGE`; a disallowed type maps to `415 UNSUPPORTED_FILE_TYPE`.
- **Integrity.** SHA-256 is computed while streaming and stored in `documents.sha256`. Download recomputes only on integrity-check jobs, not on every request.
- **Authorization.** Download is a controller endpoint guarded by `DOCUMENT_READ`; the service resolves the owning record (patient, consultation, lab item, employee, invoice) and applies the owning module's branch/role rule before opening the stream. Object keys are never exposed to the client.
- **Compensation.** The object is written first, then the metadata row. If the transaction fails, the service deletes the object; an orphan sweep reconciles storage against the table.
- **Local volume** must be an encrypted volume in production and included in backups. The application does not encrypt file contents itself.

---

## 8. Notification and provider abstraction

Notification is a fan-out problem: one domain event, one or more channels, one inbox row per recipient.

```mermaid
flowchart LR
    EV["Domain event<br/>appointment reminder, result released,<br/>low stock, invoice overdue, leave decision"]
    NS["NotificationService<br/>persist + dispatch"]
    DB[("notifications")]
    DISP["NotificationDispatcher<br/>selects channels"]
    IN["InAppChannel<br/>writes inbox row"]
    EM["EmailChannel<br/>SMTP"]
    SM["SmsChannel<br/>HTTP gateway"]

    EV --> NS
    NS --> DB
    NS --> DISP
    DISP --> IN
    DISP --> EM
    DISP --> SM
    IN --> DB
```

- **SPI.** `NotificationChannel` exposes `Channel channel()`, `boolean enabled()`, `DeliveryResult send(NotificationMessage)`. Adding a provider means adding an implementation and configuration, not touching domain modules.
- **Channels.** `IN_APP` is always available and is the source of the `/notifications` inbox. `EMAIL` and `SMS` are enabled only when their provider configuration is present; when disabled, the dispatcher records the channel as skipped instead of failing the business action.
- **Triggering.** Domain services publish an application event; a listener annotated `@TransactionalEventListener(phase = AFTER_COMMIT)` calls the dispatcher. Notifications are therefore never sent for a rolled-back transaction and never block the request thread.
- **Persistence.** One `notifications` row per `(event, recipient, channel)`. `status` moves `PENDING → SENT` or `FAILED`; `IN_APP` rows are `SENT` on insert with `sent_at` set and `read_at` null. Failed external sends are retried with exponential backoff by a scheduled worker; the idempotency key is `reference_type + reference_id + type + user_id + channel`, enforced by a unique index or a pre-insert check.
- **Content.** Templates are plain text plus a small variable map; no HTML email template engine is required. Messages must never contain full clinical results — they carry a reference and a call to action, and the recipient reads the record through an authorized endpoint.

---

## 9. Cross-cutting conventions

| Concern | Decision |
|---------|----------|
| Response envelope | `{ success, data, error, timestamp }`; lists use `PageResponse` inside `data` |
| Error codes | `ErrorCode` enum; `error.code` is the machine contract, `error.message` the user text, `error.fieldErrors` per-field validation |
| Pagination | `page` (0-based), `size` (default 20, max 100), `sort=<field>,<asc|desc>`; unknown sort fields rejected |
| Correlation | `X-Correlation-Id` accepted/generated, echoed, stored on audit rows, present in log pattern |
| Time | All instants UTC; API serializes ISO-8601 with `Z`; branch timezone is display-only |
| Money | `BigDecimal(12,2)`; currency stored on invoice and organization; no floating point anywhere |
| IDs | `BIGINT AUTO_INCREMENT`; business numbers (patient, invoice, PO, transfer) are separate unique strings scoped by organization |
| Audit | `AuditService` only; actions from `AuditActions`; no clinical payloads in `details` |
| Secrets | Only from environment; dev defaults exist for local boot and are called out in the deployment guide |
| Schema | Flyway forward-only; `ddl-auto: validate`; one migration per lane; applied files are never edited |

---

## 10. Deployment topology

Three containers on one Docker network. Only the frontend publishes a port in production.

| Container | Image (reference) | Internal port | Published (prod) | Persistent state |
|-----------|-------------------|---------------|------------------|------------------|
| `db` | `mysql:8.4` | 3306 | none | `db_data` volume |
| `backend` | `eclipse-temurin:17-jre` + `medical-erp-backend.jar` | 8080 | none | `documents` volume (when local storage) |
| `frontend` | `nginx:1.27-alpine` + Vite `dist` | 80 | `443`/`80` via host or external LB | none |

Startup order is enforced by health checks: `db` healthy (MySQL accepts connections) → `backend` healthy (`/actuator/health` reports `UP`, which includes the datasource) → `frontend` starts. Flyway runs inside the backend on boot before the HTTP port accepts traffic.

Production TLS terminates at nginx or an upstream load balancer. The backend is not exposed to the internet. Horizontal scaling of the backend is possible only after moving document storage to S3-compatible storage and externalizing the notification retry worker; the current local-storage default assumes a single backend instance.

Operational detail — environment variables, health commands, backups, and the production checklist — is in [`deployment-guide.md`](deployment-guide.md).

---

## 11. Architectural invariants

These are the statements a reviewer can falsify. Breaking one is an architecture defect, not a style issue.

1. No controller returns an entity or accepts one.
2. No branch-scoped service method reads or writes without `assertBranchAccess` on the branch it touches.
3. No query for branch data omits `branch_id` from its predicate (except explicitly org-wide catalog reads and reports, which enforce the branch set in the query builder).
4. No organization id is accepted from a request body; it comes from the principal.
5. No money, clinical record or audit row is hard-deleted.
6. No mutating endpoint lacks an audit action.
7. No module reaches into another module's repository or entity.
8. No applied Flyway migration is edited; schema change means a new version.
9. No clinical payload is written to `audit_logs.details` or application logs.
10. No authorization decision exists only in the frontend.
