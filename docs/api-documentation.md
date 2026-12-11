# API documentation

This document is derived from the backend source, not from a specification. Every path below
appears in a `@RestController` class under `backend/src/main/java/com/medicalerp`, with the
permission taken from that method's `@PreAuthorize` expression. If an endpoint is not in this
file, it does not exist; see [Modules without an HTTP surface](#modules-without-an-http-surface)
for the three modules that have services and DTOs but no controllers.

Sources of record:

| Concern | Source |
|---|---|
| Routing, permissions, status codes | `*/controller/*.java`, `auth/AuthController.java` |
| Request/response shapes | `*/dto/*Dtos.java`, `auth/dto/*.java` |
| Envelope and error body | `common/response/ApiResponse.java`, `common/response/PageResponse.java` |
| Error codes | `common/exception/ErrorCode.java` |
| Exception → HTTP mapping | `common/exception/GlobalExceptionHandler.java` |
| Filter chain, allow-list, CORS | `config/SecurityConfig.java` |
| Correlation id | `common/correlation/CorrelationIdFilter.java` |

---

## 1. Base conventions

| Item | Value |
|---|---|
| Base path | `/api/v1` |
| Default port | `8080` (`server.port`, `SERVER_PORT`) |
| Request/response body | `application/json`, UTF-8 |
| File upload | `multipart/form-data` (`POST /api/v1/documents` only) |
| File download | Raw bytes (`GET /api/v1/documents/{id}/download` only) |
| Access token header | `Authorization: Bearer <jwt>` |
| Refresh token | `merp_refresh` cookie, `Path=/api/v1/auth`, `HttpOnly` |
| Correlation header | `X-Correlation-Id` (request and response) |
| Swagger UI | `GET /swagger-ui.html` |
| OpenAPI document | `GET /api-docs` |
| Health | `GET /actuator/health`, `/actuator/health/**`, `/actuator/info` |

`/swagger-ui.html`, `/swagger-ui/**` and `/api-docs/**` are unauthenticated in
`SecurityConfig.filterChain`. That is a deployment decision the operator inherits: the OpenAPI
document enumerates every route and permission, so production should either block these paths at
the edge or remove them from the allow-list. The `prod` Spring profile
(`application-prod.yml`) takes the other route: it sets
`springdoc.api-docs.enabled` and `springdoc.swagger-ui.enabled` from `API_DOCS_ENABLED`
(default `false`), so in a prod-profile deployment both paths are disabled unless the operator
explicitly enables them for a controlled review window.

### 1.1 Authentication per endpoint

Two mechanisms exist and only these two:

1. **Public** — permitted by `SecurityConfig`: `POST /api/v1/auth/login`,
   `POST /api/v1/auth/refresh`, `POST /api/v1/auth/logout`, `OPTIONS /**`, the actuator
   health/info paths, and the Swagger/OpenAPI paths.
2. **Authenticated** — everything else (`.anyRequest().authenticated()`). On top of that,
   endpoints annotated with `@PreAuthorize` additionally require the named authority.

`GET /api/v1/auth/me` and `POST /api/v1/auth/change-password` carry **no** `@PreAuthorize`; they
only require a valid access token. Every other endpoint below requires both a valid token and the
listed permission.

A failed authentication produces `401` before the controller runs. A missing permission produces
`403 ACCESS_DENIED`.

### 1.2 Success envelope

`ApiResponse<T>` is `{success, data, error, timestamp}`. Jackson is configured with
`spring.jackson.default-property-inclusion: non_null`, so null members are omitted from the wire
form. A successful response therefore has no `error` key:

```json
{
  "success": true,
  "data": {
    "id": 12,
    "code": "BR-NORTH"
  },
  "timestamp": "2026-12-11T09:14:03.512Z"
}
```

`data` is omitted when a handler returns `ApiResponse.ok()` (logout, change password, document
delete). The response is then `{"success":true,"timestamp":"..."}`.

### 1.3 Error envelope

```json
{
  "success": false,
  "error": {
    "code": "BRANCH_ACCESS_DENIED",
    "message": "You are not authorized to access this branch's records",
    "fieldErrors": null
  },
  "timestamp": "2026-12-11T09:14:03.512Z"
}
```

`error.fieldErrors` is a `Map<String,String>` and appears only for bean-validation failures:

```json
{
  "success": false,
  "error": {
    "code": "VALIDATION_FAILED",
    "message": "Validation failed",
    "fieldErrors": {
      "email": "must not be blank",
      "fullName": "size must be between 0 and 200"
    }
  },
  "timestamp": "2026-12-11T09:14:03.512Z"
}
```

`error.message` is safe to display. Stack traces and internal exception text never reach the
client (`server.error.include-message: never`, `include-stacktrace: never`, and
`GlobalExceptionHandler.handleUnexpected` returns a fixed string).

### 1.4 Pagination

Every list endpoint that pages returns `ApiResponse<PageResponse<T>>`:

```json
{
  "content": [],
  "page": 0,
  "size": 20,
  "totalElements": 0,
  "totalPages": 0,
  "first": true,
  "last": true
}
```

Query parameters are `page` (zero-based, default `0`) and `size` (default `20`). Exceptions:

| Endpoint group | Default size | Hard limit |
|---|---|---|
| `GET /api/v1/doctors` | `50` | none declared |
| `GET /api/v1/patients/lookup` | `limit=20` | none declared |
| `GET /api/v1/audit-logs` | `20` | clamped to `100` |
| `GET /api/v1/documents` | `20` | clamped to `100` |
| `GET /api/v1/notifications` | `20` | clamped to `100` |
| `GET /api/v1/branches`, `/api/v1/lab/tests` | `20` | clamped to `100` |
| `GET /api/v1/consultations`, `/prescriptions` | `20` | `@Max(200)` → `400` above 200 |

Endpoints that return an unpaged collection use `ApiResponse<List<T>>` and are marked "list (all)"
below. `GET /api/v1/branches/accessible` and `GET /api/v1/organizations` are deliberately
unpaged: the result set is bounded by the caller's assignments.

### 1.5 Correlation ids

`CorrelationIdFilter` runs at `HIGHEST_PRECEDENCE`. It accepts an inbound `X-Correlation-Id` up to
128 characters, otherwise generates a UUID, puts it in the SLF4J MDC, and echoes it on the
response. The logging pattern includes `%X{correlationId}`. Every audit row written during the
request stores the same value in `audit_logs.correlation_id`, so a user-visible failure can be
joined to server evidence from the response header alone.

A client-supplied value is trusted as-is. It is an operational handle, not an authorization token;
it never enters a SQL predicate.

### 1.6 Data types on the wire

| Type | Format | Example |
|---|---|---|
| `Instant` | ISO-8601 UTC | `2026-12-11T09:14:03.512Z` |
| `LocalDate` | `yyyy-MM-dd` | `1988-04-17` |
| `LocalTime` | `HH:mm:ss` | `09:30:00` |
| `BigDecimal` (money) | number, 2 decimals | `125.00` |
| Enums | uppercase string | `"SCHEDULED"` |
| Ids | JSON number (64-bit) | `42` |

Money is `BigDecimal` with `precision = 12, scale = 2`. Timestamps are persisted in UTC
(`hibernate.jdbc.time_zone: UTC`).

---

## 2. Error codes

Complete list from `ErrorCode.java` (19 values) with the HTTP status each is raised with.

| Code | HTTP | Meaning | Raised by |
|---|---|---|---|
| `VALIDATION_FAILED` | 400 | Bean validation failed; see `fieldErrors` | `GlobalExceptionHandler.handleValidation` |
| `VALIDATION_FAILED` | 400 | Missing or mistyped query/path parameter | `handleBadRequest` |
| `AUTHENTICATION_FAILED` | 401 | No principal in the security context | `SecurityUtils.currentPrincipal`, filter entry point |
| `INVALID_CREDENTIALS` | 401 | Unknown email or wrong password at login | `AuthService.login` |
| `INVALID_CREDENTIALS` | 400 | Wrong `currentPassword` on change-password | `AuthService.changePassword` |
| `ACCOUNT_LOCKED` | 423 | `locked_until` is in the future | `AuthService.login` |
| `ACCOUNT_DISABLED` | 403 | `users.enabled = 0`, checked after password match | `AuthService.login`, `AuthService.refresh` |
| `TOKEN_INVALID` | 401 | Refresh cookie missing or hash unknown | `AuthService.refresh` |
| `TOKEN_EXPIRED` | 401 | A **revoked** refresh token was presented (reuse) | `AuthService.refresh` |
| `ACCESS_DENIED` | 403 | `@PreAuthorize` denied, or an explicit service denial | `GlobalExceptionHandler`, `ApiException.denied` |
| `NOT_FOUND` | 404 | Entity id does not exist, or unmapped path | `ApiException.notFound`, `handleNoResource` |
| `CONFLICT` | 409 | Duplicate code/number, immutability-adjacent state clash | `ApiException.conflict` |
| `BRANCH_ACCESS_DENIED` | 403 | Target branch not in the principal's assignments | `ApiException.branchDenied` |
| `ORGANIZATION_ACCESS_DENIED` | 403 | Target organization differs from the principal's | `SecurityUtils.assertOrganizationAccess` |
| `BUSINESS_RULE_VIOLATION` | 400 | Domain rule rejected the request | `ApiException.badRequest` |
| `INSUFFICIENT_STOCK` | 409 | Requested quantity exceeds available batch stock | Inventory/pharmacy services (no HTTP route yet) |
| `DOUBLE_BOOKING` | 409 | Doctor already has an appointment in that slot | `AppointmentService` |
| `IMMUTABLE_RECORD` | 409 | Finalized consultation, issued prescription, completed lab request | `ConsultationService`, `PrescriptionService`, `LabRequestService` |
| `FILE_TOO_LARGE` | 413 | Upload exceeds `app.documents.max-size-bytes` or the servlet limit | `LocalDocumentStorageService`, `handleUploadSize` |
| `UNSUPPORTED_FILE_TYPE` | 415 | Declared type not allow-listed, or magic bytes disagree | `LocalDocumentStorageService` |
| `INTERNAL_ERROR` | 500 | Unhandled exception; details are logged, never returned | `handleUnexpected` |

Two notes on this table:

- `TOKEN_EXPIRED` is raised only for **reuse of a revoked** token, not for a token past its
  `expires_at`. A refresh token past `expires_at` is not `isActive()` either, so it also lands in
  the reuse branch — which is why the message reads "Refresh token expired".
- The `401` written directly by the filter chain is not produced by `ApiResponse`; see
  [Contract deviations](#12-contract-deviations).

---

## 3. Endpoints by module

Legend: *Permission* is the authority string in `@PreAuthorize`; `—` means no `@PreAuthorize`
(authentication still required unless the path is public). All paths are relative to the server
root and already include `/api/v1`.

### 3.1 Auth — `/api/v1/auth`

| METHOD | PATH | PERMISSION | DESCRIPTION |
|---|---|---|---|
| POST | `/api/v1/auth/login` | public | Email + password. Returns access token in the body and sets the refresh cookie. 423 when locked, 403 when disabled, 401 on bad credentials. |
| POST | `/api/v1/auth/refresh` | public (cookie) | Rotates the refresh token and returns a new access token. Reuse of a revoked token revokes every active token for that user and returns 401 `TOKEN_EXPIRED`. |
| POST | `/api/v1/auth/logout` | public (cookie) | Revokes the presented refresh token and clears the cookie with `Max-Age=0`. Idempotent: a missing cookie returns success. |
| GET | `/api/v1/auth/me` | — (authenticated) | Current session: user, organization, home branch, branch ids, roles, permissions, `mustChangePassword`. |
| POST | `/api/v1/auth/change-password` | — (authenticated) | Verifies `currentPassword`, rejects reuse of the same password, re-hashes, clears `mustChangePassword`, revokes all refresh tokens. |

`LoginResponse` is the body of both `/login` and `/refresh`:

```json
{
  "accessToken": "<jwt>",
  "tokenType": "Bearer",
  "expiresInSeconds": 900,
  "user": { }
}
```

### 3.2 Organizations — `/api/v1/organizations`

| METHOD | PATH | PERMISSION | DESCRIPTION |
|---|---|---|---|
| GET | `/api/v1/organizations/current` | `ORG_READ` | The caller's own organization. |
| GET | `/api/v1/organizations` | `ORG_READ` | List (all). `SUPER_ADMIN` sees every organization; everyone else sees exactly their own. |
| GET | `/api/v1/organizations/{id}` | `ORG_READ` | One organization. Cross-organization access → 403 `ORGANIZATION_ACCESS_DENIED`. |
| POST | `/api/v1/organizations` | `ORG_WRITE` | Creates an organization. **201**. `SUPER_ADMIN` only; duplicate `code` → 409. |
| PUT | `/api/v1/organizations/{id}` | `ORG_WRITE` | Updates legal profile, contact fields, currency, timezone. |

### 3.3 Branches — `/api/v1/branches`

| METHOD | PATH | PERMISSION | DESCRIPTION |
|---|---|---|---|
| GET | `/api/v1/branches` | `BRANCH_READ` | Paged. Filters: `search` (name/code/city), `active`. Non-super-admin results are limited to assigned branches. |
| GET | `/api/v1/branches/accessible` | `BRANCH_READ` | List (all) of branches the caller may operate in — the intended source for a branch switcher. |
| GET | `/api/v1/branches/{id}` | `BRANCH_READ` | One branch. Branch access is asserted; cross-organization → 403. |
| POST | `/api/v1/branches` | `BRANCH_WRITE` | Creates a branch under the caller's organization. **201**. Duplicate `code` per organization → 409. |
| PUT | `/api/v1/branches/{id}` | `BRANCH_WRITE` | Updates name, address, contact profile. |
| PATCH | `/api/v1/branches/{id}/status` | `BRANCH_WRITE` | Activates/deactivates a branch. Audited as `BRANCH_STATUS_CHANGED`. |

### 3.4 Departments — `/api/v1`

Departments are addressed through the branch that owns them for collection operations, and by
their own id for row operations.

| METHOD | PATH | PERMISSION | DESCRIPTION |
|---|---|---|---|
| GET | `/api/v1/branches/{branchId}/departments` | `DEPARTMENT_READ` | List (all) departments in a branch. Branch access asserted. |
| POST | `/api/v1/branches/{branchId}/departments` | `DEPARTMENT_WRITE` | Creates a department in that branch. **201**. |
| PUT | `/api/v1/departments/{id}` | `DEPARTMENT_WRITE` | Updates `name` and `kind` only (`UpdateDepartmentRequest` has no `code`, no branch move). |
| PATCH | `/api/v1/departments/{id}/status` | `DEPARTMENT_WRITE` | Activates/deactivates a department. |

### 3.5 Users — `/api/v1/users`

| METHOD | PATH | PERMISSION | DESCRIPTION |
|---|---|---|---|
| GET | `/api/v1/users` | `USER_READ` | Paged. Filters: `search` (name/email), `branchId`, `role` (role code). Always restricted to the caller's organization; non-super-admin is further restricted to assigned branches. |
| GET | `/api/v1/users/{id}` | `USER_READ` | One user. `assertManageable` applies organization and branch scope. |
| POST | `/api/v1/users` | `USER_WRITE` | Creates a user. **201**. `password` min 8 max 72, `roleCodes` non-empty, optional `branchIds` + `homeBranchId`. A non-super-admin cannot grant `SUPER_ADMIN`. |
| PUT | `/api/v1/users/{id}` | `USER_WRITE` | Updates `fullName`, `phone`, `designation`, `homeBranchId`. |
| PATCH | `/api/v1/users/{id}/status` | `USER_WRITE` | Enables/disables an account. Audited as `USER_DISABLED` / `USER_UPDATED`. |
| PUT | `/api/v1/users/{id}/roles` | `USER_WRITE` | Replaces the role set. Audited as `ROLE_CHANGED`. `SUPER_ADMIN` grant restricted as above. |
| PUT | `/api/v1/users/{id}/branches` | `USER_WRITE` | Replaces `user_branch_assignments`. Every branch id must be in the caller's scope. |
| GET | `/api/v1/users/{id}/branches` | `USER_READ` | List (all) of the user's branch assignments with `assignmentRole` and `active`. |

### 3.6 Roles and permissions — `/api/v1`

| METHOD | PATH | PERMISSION | DESCRIPTION |
|---|---|---|---|
| GET | `/api/v1/roles` | `ROLE_READ` | List (all) roles with their permission codes. |
| GET | `/api/v1/roles/{id}` | `ROLE_READ` | One role. |
| GET | `/api/v1/permissions` | `ROLE_READ` | List (all) permission definitions (`code`, `description`, `module`). |
| PUT | `/api/v1/roles/{id}/permissions` | `ROLE_WRITE` | Replaces a role's permission set. Effective on the **next request** for affected users, because the principal is re-loaded from the database per request. |

### 3.7 Settings — `/api/v1/settings`

| METHOD | PATH | PERMISSION | DESCRIPTION |
|---|---|---|---|
| GET | `/api/v1/settings` | `SETTINGS_READ` | List (all) organization-scoped key/value rows visible to the caller. |
| PUT | `/api/v1/settings/{key}` | `SETTINGS_WRITE` | Upserts one key. `key` is a path variable (max 120); the value is max 2000 characters. Body `platformDefault=true` writes the platform-default row (`organization_id` null) and is rejected `403` unless the caller is `SUPER_ADMIN`; otherwise the row is scoped to the caller's organization. |

### 3.8 Audit log — `/api/v1/audit-logs`

| METHOD | PATH | PERMISSION | DESCRIPTION |
|---|---|---|---|
| GET | `/api/v1/audit-logs` | `AUDIT_READ` | Paged, newest first. Filters: `search` (email/entityId/details, case-insensitive), `action` (exact, upper-cased), `branchId`, `from`, `to` (ISO date-time). Non-super-admin sees own organization only, and only rows whose `branch_id` is in their assignments **or null**. Size clamped to 100. |

There is deliberately no write, update or delete route. `audit_logs` is written only by
`AuditService` and has no `updated_at` column.

### 3.9 Patients — `/api/v1/patients`

| METHOD | PATH | PERMISSION | DESCRIPTION |
|---|---|---|---|
| GET | `/api/v1/patients` | `PATIENT_READ` | Paged. Filters: `search` (patient number/name/phone/email), `branchId`, `active`. Restricted to accessible branches. |
| POST | `/api/v1/patients` | `PATIENT_WRITE` | Registers a patient. `branchId` required and asserted. Allocates `P-<branchCode>-<6 digits>`. **200**. |
| GET | `/api/v1/patients/lookup` | `PATIENT_READ_ORG_WIDE` | List (all) cross-branch lookup by `query`, `limit` default 20. The only endpoint gated by this permission. |
| GET | `/api/v1/patients/{id}` | `PATIENT_READ` | One patient with identifiers. Organization and branch asserted before serialization. |
| PUT | `/api/v1/patients/{id}` | `PATIENT_WRITE` | Updates demographics. Moving a patient to another branch is rejected with 400 `BUSINESS_RULE_VIOLATION`. |
| GET | `/api/v1/patients/{id}/timeline` | `PATIENT_READ` | Patient plus appointment history. |

### 3.10 Doctors — `/api/v1/doctors`

| METHOD | PATH | PERMISSION | DESCRIPTION |
|---|---|---|---|
| GET | `/api/v1/doctors` | `DOCTOR_READ` | Paged, default size **50**. Filters: `branchId`, `departmentId`, `search`. |
| POST | `/api/v1/doctors` | `DOCTOR_WRITE` | Creates a doctor profile (specialty, license, slot length, consultation fee). |
| GET | `/api/v1/doctors/{id}` | `DOCTOR_READ` | One doctor. |
| PUT | `/api/v1/doctors/{id}` | `DOCTOR_WRITE` | Updates the profile. |
| GET | `/api/v1/doctors/{id}/availability` | `DOCTOR_READ` | Availability for `date` (optional, defaults to today). Hard-coded 09:00–17:00 window in 30-minute slots, each flagged `booked` when a `BLOCKING`-status appointment starts there. If the doctor is unavailable or employment status is not `ACTIVE`, the response is returned with `available=false` and an empty slot list. |

### 3.11 Appointments — `/api/v1/appointments`

| METHOD | PATH | PERMISSION | DESCRIPTION |
|---|---|---|---|
| GET | `/api/v1/appointments` | `APPOINTMENT_READ` | Paged. Filters: `branchId`, `doctorId`, `patientId`, `date`, `status`. |
| POST | `/api/v1/appointments` | `APPOINTMENT_WRITE` | Books a slot. Re-checks overlap inside the transaction; a clash is 409 `DOUBLE_BOOKING`. |
| GET | `/api/v1/appointments/today` | `APPOINTMENT_READ` | List (all) of today's appointments, optionally narrowed to `branchId`. |
| GET | `/api/v1/appointments/{id}` | `APPOINTMENT_READ` | One appointment. |
| PUT | `/api/v1/appointments/{id}` | `APPOINTMENT_WRITE` | Reschedules / edits. Re-checks the slot. |
| PATCH | `/api/v1/appointments/{id}/status` | `APPOINTMENT_WRITE` | Status transition (`SCHEDULED`, `CHECKED_IN`, `IN_CONSULTATION`, `COMPLETED`, `CANCELLED`, `NO_SHOW`). Illegal transitions → 400 `BUSINESS_RULE_VIOLATION`. |

### 3.12 Consultations — `/api/v1/consultations`

| METHOD | PATH | PERMISSION | DESCRIPTION |
|---|---|---|---|
| POST | `/api/v1/consultations` | `CONSULTATION_WRITE` | Opens a consultation for a patient/doctor/appointment in a branch. |
| GET | `/api/v1/consultations/{id}` | `CONSULTATION_READ` | One consultation with diagnoses. |
| GET | `/api/v1/consultations` | `CONSULTATION_READ` | Paged. Filters: `branchId`, `patientId`, `doctorId`, `status`, `from`, `to`. Size max 200. |
| PUT | `/api/v1/consultations/{id}` | `CONSULTATION_WRITE` | Edits a `DRAFT`. A finalized row → 409 `IMMUTABLE_RECORD`. |
| POST | `/api/v1/consultations/{id}/finalize` | `CONSULTATION_WRITE` | `DRAFT` → finalized, stamps `finalized_at` / `finalized_by`. |
| POST | `/api/v1/consultations/{id}/amend` | `CONSULTATION_WRITE` | Creates an amendment linked by `amended_from_id` with a mandatory reason. |
| POST | `/api/v1/consultations/{id}/prescriptions` | `CONSULTATION_WRITE` | Creates a prescription inside the consultation. |

### 3.13 Prescriptions — `/api/v1/prescriptions`

| METHOD | PATH | PERMISSION | DESCRIPTION |
|---|---|---|---|
| GET | `/api/v1/prescriptions` | `CONSULTATION_READ` **or** `PHARMACY_READ` | Paged. Filters: `branchId`, `patientId`, `status`. |
| GET | `/api/v1/prescriptions/pending-dispense` | `PHARMACY_READ` | List (all) issued prescriptions awaiting dispensing. `branchId` is **required** and asserted. |
| GET | `/api/v1/prescriptions/{id}` | `CONSULTATION_READ` **or** `PHARMACY_READ` | One prescription with items. |
| PUT | `/api/v1/prescriptions/{id}` | `CONSULTATION_WRITE` | Edits a `DRAFT`. Issued rows → 409 `IMMUTABLE_RECORD`. |
| POST | `/api/v1/prescriptions/{id}/issue` | `CONSULTATION_WRITE` | `DRAFT` → `ISSUED`. |
| POST | `/api/v1/prescriptions/{id}/cancel` | `CONSULTATION_WRITE` | Cancels with a mandatory reason. |

Note: **issuing is available, dispensing is not.** `PHARMACY_DISPENSE` exists as a permission but
no controller consumes it; see §11.

### 3.14 Laboratory — `/api/v1/lab`

| METHOD | PATH | PERMISSION | DESCRIPTION |
|---|---|---|---|
| POST | `/api/v1/lab/requests` | `LAB_WRITE` | Creates a lab request with one or more catalog tests. |
| GET | `/api/v1/lab/requests` | `LAB_READ` | Paged. Filters: `branchId`, `status`, `patientId`, `doctorId`, `technicianId`, `from`, `to`. |
| GET | `/api/v1/lab/requests/{id}` | `LAB_READ` | One request with items and results. |
| POST | `/api/v1/lab/requests/{id}/collect-sample` | `LAB_WRITE` | `PENDING` → `SAMPLE_COLLECTED`. |
| POST | `/api/v1/lab/requests/{id}/assign` | `LAB_WRITE` | Assigns a technician. |
| PUT | `/api/v1/lab/requests/{id}/results` | `LAB_WRITE` | Enters per-item values/flags. |
| POST | `/api/v1/lab/requests/{id}/complete` | `LAB_WRITE` | Marks the request complete. |
| POST | `/api/v1/lab/requests/{id}/verify` | `LAB_VERIFY` | Clinician review. Result rows are immutable afterwards (409 `IMMUTABLE_RECORD`). |
| POST | `/api/v1/lab/requests/{id}/release` | `LAB_RELEASE` | Releases results to the requesting clinician. |
| POST | `/api/v1/lab/requests/{id}/cancel` | `LAB_WRITE` | Cancels with a mandatory reason. |
| GET | `/api/v1/lab/patients/{patientId}/history` | `LAB_READ` | List (all) of that patient's requests, newest first. |
| GET | `/api/v1/lab/tests` | `LAB_READ` | Paged catalog. Filters: `branchId`, `category`, `active`, `search`. |
| POST | `/api/v1/lab/tests` | `LAB_WRITE` | Creates a catalog test. `code` unique per organization. |
| PUT | `/api/v1/lab/tests/{id}` | `LAB_WRITE` | Updates name, category, unit, reference range, price. |
| PATCH | `/api/v1/lab/tests/{id}/status` | `LAB_WRITE` | Activates/deactivates a catalog test. |

`branchId` on `GET /lab/tests` is a filter over an organization-wide catalog (`lab_tests.branch_id`
is nullable). See [branch-data-isolation.md](branch-data-isolation.md#7-what-is-not-isolated).

### 3.15 Pharmacy, inventory, billing — no endpoints

| MODULE | PATH | PERMISSION | DESCRIPTION |
|---|---|---|---|
| Pharmacy | — | — | No controller class. `MedicineRequest`, `DispenseRequest`, `PharmacyDtos` and `DispensingService` exist and compile, but nothing maps `/api/v1/pharmacy`. |
| Inventory | — | — | No controller class. `SupplierRequest`, `PurchaseOrderCreateRequest`, `StockTransferRequest`, `InventoryDtos` and the stock services exist; nothing maps `/api/v1/inventory`. |
| Billing | — | — | No controller class. `CreateInvoiceRequest`, `RecordPaymentRequest`, `InvoiceService`, `PaymentService`, `FinanceReportService` exist; nothing maps `/api/v1/billing`. |

An authenticated request to any of those prefixes resolves to no handler and returns
`404 NOT_FOUND` (Spring's `NoResourceFoundException` → `GlobalExceptionHandler`). An
unauthenticated request returns `401` first, because `.anyRequest().authenticated()` matches before
dispatch.

### 3.16 HR — `/api/v1/hr`

| METHOD | PATH | PERMISSION | DESCRIPTION |
|---|---|---|---|
| GET | `/api/v1/hr/employees` | `HR_READ` | Paged. Filters: `branchId`, `departmentId`, `status`, `search`. |
| POST | `/api/v1/hr/employees` | `HR_WRITE` | Creates an employee record. `employeeNumber` unique per organization. |
| GET | `/api/v1/hr/employees/{id}` | `HR_READ` | One employee. Returns `EmployeeDetailDto` (with `salary`) only when the caller has `SALARY_READ`; otherwise `EmployeeDto`, which has no salary field at all. Same rule on `POST`/`PUT`: sending a non-null `salary` without `SALARY_READ` → `403 ACCESS_DENIED`. The paged list always returns the salary-free `EmployeeDto`. |
| PUT | `/api/v1/hr/employees/{id}` | `HR_WRITE` | Updates profile, department, designation, employment status. |
| PATCH | `/api/v1/hr/employees/{id}/status` | `HR_WRITE` | Employment status transition. Audited. |
| GET | `/api/v1/hr/employees/{id}/attendance` | `HR_READ` | List (all) attendance rows for a range (`from`, `to`). |
| GET | `/api/v1/hr/summary` | `HR_READ` | Headcount/attendance/leave summary, optionally narrowed to `branchId`. |
| GET | `/api/v1/hr/attendance` | `HR_READ` | Paged. Filters: `branchId`, `date`, `employeeId`. |
| POST | `/api/v1/hr/attendance` | `HR_WRITE` | Records one attendance row. |
| POST | `/api/v1/hr/attendance/bulk` | `HR_WRITE` | Records many rows in one transaction; returns per-row results. |
| GET | `/api/v1/hr/leaves` | `HR_READ` | Paged. Filters: `branchId`, `status`, `employeeId`. |
| POST | `/api/v1/hr/leaves` | `HR_WRITE` | Files a leave request. |
| POST | `/api/v1/hr/leaves/{id}/approve` | `HR_APPROVE` | Approves. Optional body `{ "note": "..." }`. |
| POST | `/api/v1/hr/leaves/{id}/reject` | `HR_APPROVE` | Rejects. Optional body `{ "note": "..." }`. |
| POST | `/api/v1/hr/leaves/{id}/cancel` | `HR_WRITE` | Cancels a pending request. |

### 3.17 Notifications — `/api/v1/notifications`

| METHOD | PATH | PERMISSION | DESCRIPTION |
|---|---|---|---|
| GET | `/api/v1/notifications` | `NOTIFICATION_READ` | Paged inbox, newest first. `unreadOnly` (default `false`). Always scoped to the authenticated principal; no recipient parameter exists. Size clamped to 100. |
| GET | `/api/v1/notifications/unread-count` | `NOTIFICATION_READ` | `UnreadCountDto` — `{ "count": <n> }` for the principal (the field is named `count`, not `unread`). |
| POST | `/api/v1/notifications/{id}/read` | `NOTIFICATION_READ` | Marks one notification read. A notification belonging to another user is not found. |
| POST | `/api/v1/notifications/read-all` | `NOTIFICATION_READ` | Marks every unread notification of the principal read. Returns `ReadAllResult` — `{ "markedRead": <n> }`. |

### 3.18 Documents — `/api/v1/documents`

| METHOD | PATH | PERMISSION | DESCRIPTION |
|---|---|---|---|
| POST | `/api/v1/documents` | `DOCUMENT_WRITE` | `multipart/form-data`. Parts: `file` (required), `entityType` (required, ≤60), `entityId` (optional), `category` (required, ≤60), `branchId` (optional, asserted when present). Allow-listed types only; magic bytes must match. Metadata persisted, bytes stored under a server-generated key. |
| GET | `/api/v1/documents/{id}/download` | `DOCUMENT_READ` | **Raw bytes**, not the envelope. `Content-Disposition: attachment`, `Content-Type` from the stored metadata, `Content-Length`. SHA-256 is re-verified against the stored digest before the bytes are returned; a mismatch is 409 `CONFLICT`. |
| GET | `/api/v1/documents` | `DOCUMENT_READ` | Paged metadata. Filters: `entityType`, `entityId`, `branchId`. Size clamped to 100. See the scoping gap in §12. |
| DELETE | `/api/v1/documents/{id}` | `DOCUMENT_WRITE` | Soft delete (`deleted_at`); the byte blob is retained. Download of a deleted document is 404. |

Upload limits: `app.documents.max-size-bytes` = 20 MiB, servlet `max-file-size` = 20 MB,
`max-request-size` = 25 MB. Allowed declared types: `application/pdf`, `image/png`, `image/jpeg`,
`image/webp`, `text/plain`. Magic-byte checks: `%PDF`, PNG signature, JPEG `FF D8 FF`, RIFF/WEBP,
and no NUL byte in the first 512 bytes for `text/plain`.

### 3.19 Reports and dashboards — `/api/v1/reports`

`ReportController` and `DashboardController` share the same root; paths do not collide.

| METHOD | PATH | PERMISSION | DESCRIPTION |
|---|---|---|---|
| GET | `/api/v1/reports/organization` | `REPORT_ORG_READ` | Super-admin dashboard: branch counts, patients, appointments, staff, pharmacy sales, lab requests, revenue, outstanding. Filters: `from`, `to` (defaults: first of month → today). |
| GET | `/api/v1/reports/branch` | `REPORT_BRANCH_READ` | Branch dashboard: today's appointments, patients, pending consultations/lab, low stock, expiring products. Query: `branchId`, `from`, `to` (all optional). Branch resolution (`ReportQueryService.resolveBranchScope`): an explicit `branchId` is asserted; null falls back to the caller's default branch, except a super-admin with no `branchId` gets organization-wide scope. |
| GET | `/api/v1/reports/branch-comparison` | `REPORT_ORG_READ` | Per-branch comparison rows. Non-super-admin is restricted to assigned branches. |
| GET | `/api/v1/reports/patients-monthly` | `REPORT_BRANCH_READ` | Monthly new-patient series. `months` default 12, clamped 1–36. |
| GET | `/api/v1/reports/revenue-monthly` | `REPORT_BRANCH_READ` | Monthly payments series. `months` default 12, clamped 1–36. |
| GET | `/api/v1/reports/appointment-status` | `REPORT_BRANCH_READ` | Appointment counts by status. |
| GET | `/api/v1/reports/department-activity` | `REPORT_BRANCH_READ` | Encounter counts by department. |
| GET | `/api/v1/reports/financial` | `REPORT_BRANCH_READ` | Invoiced, collected, outstanding, refunds. |
| GET | `/api/v1/reports/audit-summary` | `REPORT_BRANCH_READ` | Audit action counts for the period. |

Reporting is read-only and writes no audit rows (stated in both controller Javadocs). Aggregate
SQL is executed as native queries and always carries an `organization_id` predicate plus, when
resolved, a `branch_id` predicate.

---

## 4. Worked example — login

```http
POST /api/v1/auth/login HTTP/1.1
Host: localhost:8080
Content-Type: application/json

{
  "email": "branchadmin@mederp.dev",
  "password": "DevPassw0rd!"
}
```

Request record `LoginRequest` (`auth/dto/LoginRequest.java`): `email` is `@NotBlank @Email`,
`password` is `@NotBlank`. The password is the dev seed password
(`app.seed.default-password`, default `DevPassw0rd!`).

Response:

```http
HTTP/1.1 200 OK
Content-Type: application/json
X-Correlation-Id: 4f1c0e0e-6f2a-4a1b-9f4e-2b7c9d1a0e33
Set-Cookie: merp_refresh=9tQ...86chars...; Path=/api/v1/auth; Max-Age=604800; HttpOnly; SameSite=Lax
```

```json
{
  "success": true,
  "data": {
    "accessToken": "eyJhbGciOiJIUzI1NiJ9.eyJpc3MiOiJtZWRpY2FsLWVycCIsInN1YiI6ImJyYW5jaGFkbWluQG1lZGVycC5kZXYiLCJ1aWQiOjMsIm9yZyI6MSwicm9sZXMiOlsiQlJBTkNIX0FETUlOIl0sImlhdCI6MTc2NTQ0MTI0MywiZXhwIjoxNzY1NDQyMTQzfQ.<signature>",
    "tokenType": "Bearer",
    "expiresInSeconds": 900,
    "user": {
      "id": 3,
      "email": "branchadmin@mederp.dev",
      "fullName": "Morgan Vale",
      "designation": "Branch Administrator",
      "organizationId": 1,
      "organizationName": "Meridian Health Group",
      "homeBranchId": 1,
      "branchIds": [1],
      "roles": ["BRANCH_ADMIN"],
      "permissions": [
        "BRANCH_READ",
        "DEPARTMENT_READ",
        "DEPARTMENT_WRITE",
        "USER_READ",
        "USER_WRITE",
        "PATIENT_READ",
        "PATIENT_WRITE",
        "APPOINTMENT_READ",
        "APPOINTMENT_WRITE",
        "DOCTOR_READ",
        "DOCTOR_WRITE",
        "CONSULTATION_READ",
        "LAB_READ",
        "LAB_WRITE",
        "LAB_VERIFY",
        "LAB_RELEASE",
        "PHARMACY_READ",
        "PHARMACY_WRITE",
        "PHARMACY_DISPENSE",
        "INVENTORY_READ",
        "INVENTORY_WRITE",
        "INVENTORY_APPROVE",
        "BILLING_READ",
        "BILLING_WRITE",
        "BILLING_DISCOUNT",
        "BILLING_REFUND",
        "FINANCE_REPORT_READ",
        "HR_READ",
        "HR_WRITE",
        "HR_APPROVE",
        "REPORT_BRANCH_READ",
        "NOTIFICATION_READ",
        "AUDIT_READ",
        "DOCUMENT_READ",
        "DOCUMENT_WRITE",
        "SETTINGS_READ"
      ],
      "mustChangePassword": false
    }
  },
  "timestamp": "2026-12-11T09:14:03.512Z"
}
```

The permission list above is exactly what `CoreDevSeeder` grants `BRANCH_ADMIN`. Numeric ids come
from a fresh `dev` seed and are database-generated; they differ on any other installation. The
JWT payload is base64url of
`{"iss":"medical-erp","sub":"branchadmin@mederp.dev","uid":3,"org":1,"roles":["BRANCH_ADMIN"],"iat":...,"exp":...}`
signed with HMAC-SHA256 — the token carries no permissions, so authority changes do not require a
new token.

The `Set-Cookie` line omits `Secure` because `app.security.jwt.cookie-secure` defaults to `false`
in dev (`COOKIE_SECURE`). Production must set it to `true`.

---

## 5. Worked example — create a patient

```http
POST /api/v1/patients HTTP/1.1
Host: localhost:8080
Authorization: Bearer <accessToken>
Content-Type: application/json

{
  "branchId": 1,
  "fullName": "Elena Márquez",
  "dateOfBirth": "1988-04-17",
  "gender": "FEMALE",
  "phone": "+1-555-0188",
  "email": "elena.marquez@example.com",
  "address": "220 Chestnut Street, Springfield, IL 62704",
  "emergencyContactName": "Diego Márquez",
  "emergencyContactPhone": "+1-555-0189",
  "bloodGroup": "O+",
  "allergies": "Penicillin — urticaria",
  "identifiers": [
    { "identifierType": "MRN_LEGACY", "identifierValue": "A-99120" }
  ]
}
```

`PatientCreateRequest` (`patient/dto/PatientDtos.java`) requires `branchId` (`@NotNull`) and
`fullName` (`@NotBlank`, ≤200). `dateOfBirth` must be in the past. `email` must be a valid address.
`identifiers` is optional; each entry needs `identifierType` (≤40) and `identifierValue` (≤80).

Preconditions enforced in `PatientService.create`: `assertBranchAccess(branchId)`, then the branch's
organization must equal the principal's (`assertOrganizationAccess`). The patient number is
allocated per branch as `P-<branchCode>-<six digits>`, retried up to a fixed number of attempts on
collision.

Response:

```json
{
  "success": true,
  "data": {
    "id": 57,
    "organizationId": 1,
    "branchId": 1,
    "branchName": "Northside Clinic",
    "patientNumber": "P-BR-NORTH-000057",
    "fullName": "Elena Márquez",
    "dateOfBirth": "1988-04-17",
    "gender": "FEMALE",
    "phone": "+1-555-0188",
    "email": "elena.marquez@example.com",
    "address": "220 Chestnut Street, Springfield, IL 62704",
    "emergencyContactName": "Diego Márquez",
    "emergencyContactPhone": "+1-555-0189",
    "bloodGroup": "O+",
    "allergies": "Penicillin — urticaria",
    "active": true,
    "identifiers": [
      {
        "id": 31,
        "branchId": 1,
        "identifierType": "MRN_LEGACY",
        "identifierValue": "A-99120"
      }
    ],
    "createdAt": "2026-12-11T09:20:44.118Z",
    "updatedAt": "2026-12-11T09:20:44.118Z"
  },
  "timestamp": "2026-12-11T09:20:44.131Z"
}
```

Two things are worth knowing before integrating:

- **This endpoint returns `200`, not `201`.** Only organizations, branches, departments and users
  are annotated `@ResponseStatus(HttpStatus.CREATED)`.
- The patient number is six digits zero-padded (`String.format("%06d", n)`) and unique per
  organization, not globally.

---

## 6. Worked example — record a payment (not reachable)

The requested example cannot be executed: `com.medicalerp.billing` has services and DTOs but **no
`@RestController`**, so there is no payment endpoint. The shapes below are the real records from
`billing/dto/BillingDtos.java`; they are what a future controller would bind. They are included so
the gap is unambiguous, not as an integration contract.

`RecordPaymentRequest`:

```json
{
  "invoiceId": 1042,
  "amount": 125.00,
  "method": "CARD",
  "reference": "AUTH-9F32-1188",
  "notes": "Balance settled at reception"
}
```

Constraints on the record: `invoiceId` `@NotNull`; `amount` `@NotNull`, minimum `0.01`, 10 integer
digits / 2 decimals; `method` `@NotNull` (`PaymentMethod`); `reference` ≤120; `notes` ≤1000.

`PaymentResponse` (what the service returns to its caller today):

```json
{
  "id": 2201,
  "organizationId": 1,
  "branchId": 1,
  "invoiceId": 1042,
  "invoiceNumber": "INV-BR-NORTH-001042",
  "receiptNumber": "RCPT-BR-NORTH-002201",
  "amount": 125.00,
  "method": "CARD",
  "reference": "AUTH-9F32-1188",
  "receivedBy": 7,
  "receivedByName": "Tessa Brooks",
  "receivedAt": "2026-12-11T09:31:02.774Z",
  "notes": "Balance settled at reception"
}
```

What actually happens if you call it:

```http
POST /api/v1/billing/payments HTTP/1.1
Authorization: Bearer <accessToken>
```

```json
{
  "success": false,
  "error": {
    "code": "NOT_FOUND",
    "message": "Resource not found"
  },
  "timestamp": "2026-12-11T09:31:02.774Z"
}
```

`FinanceReportService` is likewise unreachable, so `GET /api/v1/reports/financial` is the only
financial read surface that exists today.

---

## 7. Modules without an HTTP surface

| Module | Package | Services present | DTOs present | Controller |
|---|---|---|---|---|
| Pharmacy | `com.medicalerp.pharmacy` | `MedicineCatalogService`, `DispensingService` | `PharmacyDtos` | none |
| Inventory | `com.medicalerp.inventory` | `SupplierService`, `PurchaseOrderService`, `StockTransferService`, `InventoryStockService` | `InventoryDtos` | none |
| Billing | `com.medicalerp.billing` | `InvoiceService`, `PaymentService`, `RefundService`, `FinanceReportService` | `BillingDtos` | none |

Consequences for an integrator:

- Prescriptions can be created, issued and cancelled, but cannot be dispensed through HTTP.
  `POST /api/v1/prescriptions/{id}/issue` stops at `ISSUED`.
- Stock cannot be received, transferred or adjusted through HTTP.
- Invoices and payments cannot be created through HTTP. Revenue figures appear only as aggregates
  in `/api/v1/reports/*`.

---

## Appendix A — Request sketches and response envelope per endpoint

Compact per-endpoint contract. `*` = required by bean validation (`@NotNull`/`@NotBlank`/`@NotEmpty`),
`?` = optional field. Every row returns the §1.2 envelope `ApiResponse<T>`
(`{success, data, timestamp}` on success; `data` omitted for `Void`), except document download,
falling back to the §1.3 error envelope on failure. `PageResponse<T>` is the §1.4 object inside
`data`. Status is `200` unless marked `201`. Query sketches list accepted parameters; `page`/`size`
where present default to `0`/`20`.

**Auth** — `POST /auth/login` `{email*, password*}` → `LoginResponse` + `Set-Cookie: merp_refresh=…`;
`POST /auth/refresh` no body, refresh cookie → `LoginResponse` + rotated cookie;
`POST /auth/logout` no body, refresh cookie → `Void` + cleared cookie;
`GET /auth/me` → `UserSessionDto`; `POST /auth/change-password` `{currentPassword*, newPassword* (10–100)}` → `Void`.

**Organizations** — `GET /organizations/current` → `OrganizationDto`;
`GET /organizations` → `List<OrganizationDto>`; `GET /organizations/{id}` → `OrganizationDto`;
`POST /organizations` `201` `{name*, code*, legalName?, contactEmail?, contactPhone?, address?, city?, state?, postalCode?, country?, currency? (3 chars), timezone?}` → `OrganizationDto`;
`PUT /organizations/{id}` `{name*, legalName?, contactEmail?, contactPhone?, address?, city?, state?, postalCode?, country?, currency?, timezone?, active?}` (no `code`) → `OrganizationDto`.

**Branches** — `GET /branches?search=&active=&page=&size=` → `PageResponse<BranchDto>`;
`GET /branches/accessible` → `List<BranchSummaryDto>`; `GET /branches/{id}` → `BranchDto`;
`POST /branches` `201` `{name*, code*, address?, city?, state?, postalCode?, contactNumber?, email?, timezone?, organizationId?}` → `BranchDto`;
`PUT /branches/{id}` `{name*, address?, city?, state?, postalCode?, contactNumber?, email?, timezone?}` (no `code`) → `BranchDto`;
`PATCH /branches/{id}/status` `{active*}` → `BranchDto`.

**Departments** — `GET /branches/{branchId}/departments` → `List<DepartmentDto>`;
`POST /branches/{branchId}/departments` `201` `{name*, code*, kind?}` → `DepartmentDto`;
`PUT /departments/{id}` `{name*, kind?}` → `DepartmentDto`;
`PATCH /departments/{id}/status` `{active*}` → `DepartmentDto`.

**Users** — `GET /users?search=&branchId=&role=&page=&size=` → `PageResponse<UserDto>`;
`GET /users/{id}` → `UserDto`;
`POST /users` `201` `{email*, password* (8–72), fullName*, phone?, designation?, homeBranchId?, roleCodes*[], branchIds?[]}` → `UserDto`;
`PUT /users/{id}` `{fullName*, phone?, designation?, homeBranchId?}` → `UserDto`;
`PATCH /users/{id}/status` `{enabled*}` → `UserDto`;
`PUT /users/{id}/roles` `{roleCodes*[]}` → `UserDto`;
`PUT /users/{id}/branches` `{branchIds*[]}` → `UserDto`;
`GET /users/{id}/branches` → `List<UserBranchAssignmentDto>`.

**Roles / permissions** — `GET /roles` → `List<RoleDto>`; `GET /roles/{id}` → `RoleDto`;
`GET /permissions` → `List<PermissionDto>`;
`PUT /roles/{id}/permissions` `{permissionCodes*[]}` → `RoleDto`.

**Settings** — `GET /settings` → `List<SettingDto>`;
`PUT /settings/{key}` `{value? (≤2000), description? (≤250), platformDefault?}` → `SettingDto`.

**Audit** — `GET /audit-logs?search=&action=&branchId=&from=&to=&page=&size=` → `PageResponse<AuditLogDto>`.

**Patients** — `GET /patients?search=&branchId=&active=&page=&size=` → `PageResponse<PatientSummaryDto>`;
`POST /patients` `{branchId*, fullName*, dateOfBirth? (@Past), gender?, phone?, email?, address?, emergencyContactName?, emergencyContactPhone?, bloodGroup?, allergies?, identifiers?[{identifierType*, identifierValue*}]}` → `PatientResponse`;
`GET /patients/lookup?query=&limit=20` → `List<PatientSummaryDto>`;
`GET /patients/{id}` → `PatientResponse`;
`PUT /patients/{id}` same fields as create plus `active?` (`branchId*` must equal the current branch) → `PatientResponse`;
`GET /patients/{id}/timeline` → `PatientTimelineDto {patient, appointments}`.

**Doctors** — `GET /doctors?branchId=&departmentId=&search=&page=&size=50` → `PageResponse<DoctorSummaryDto>`;
`POST /doctors` / `PUT /doctors/{id}` `{branchId*, departmentId*, userId?, fullName*, specialization?, qualification?, contactNumber?, email?, consultationFee* (≥0), employmentStatus?, available?}` → `DoctorResponse`;
`GET /doctors/{id}` → `DoctorResponse`;
`GET /doctors/{id}/availability?date=` → `DoctorAvailabilityDto`.

**Appointments** — `GET /appointments?branchId=&doctorId=&patientId=&date=&status=&page=&size=` → `PageResponse<AppointmentResponse>`;
`POST /appointments` `{branchId*, patientId*, doctorId*, departmentId?, appointmentDate*, startTime*, endTime?, reason?, notes?}` → `AppointmentResponse`;
`GET /appointments/today?branchId=` → `List<AppointmentResponse>`;
`GET /appointments/{id}` → `AppointmentResponse`;
`PUT /appointments/{id}` `{doctorId*, departmentId?, appointmentDate*, startTime*, endTime?, reason?, notes?}` (no `branchId`/`patientId`) → `AppointmentResponse`;
`PATCH /appointments/{id}/status` `{status*, note?}` → `AppointmentResponse`.

**Consultations** — `POST /consultations` `{patientId*, branchId*, appointmentId?, doctorId?, symptoms?, clinicalNotes?, diagnosisSummary?, followUpDate?, diagnoses?[{code?, description*, primary}]}` → `ConsultationDto`;
`GET /consultations/{id}` → `ConsultationDto`;
`GET /consultations?branchId=&patientId=&doctorId=&status=&from=&to=&page=&size=` (size ≤200) → `PageResponse<ConsultationDto>`;
`PUT /consultations/{id}` `{symptoms?, clinicalNotes?, diagnosisSummary?, followUpDate?, diagnoses?}` → `ConsultationDto`;
`POST /consultations/{id}/finalize` no body → `ConsultationDto`;
`POST /consultations/{id}/amend` `{amendmentReason*}` → `AmendConsultationResponse {originalId, consultation}`;
`POST /consultations/{id}/prescriptions` `{notes?, items*[{medicineName*, dosage?, frequency?, durationDays?, quantity?, instructions?}]}` → `PrescriptionDto`.

**Prescriptions** — `GET /prescriptions?branchId=&patientId=&status=&page=&size=` (size ≤200) → `PageResponse<PrescriptionDto>`;
`GET /prescriptions/pending-dispense?branchId=` (`branchId` required) → `List<PrescriptionDto>`;
`GET /prescriptions/{id}` → `PrescriptionDto`;
`PUT /prescriptions/{id}` same body as prescription create → `PrescriptionDto`;
`POST /prescriptions/{id}/issue` no body → `PrescriptionDto`;
`POST /prescriptions/{id}/cancel` `{reason*}` → `PrescriptionDto`.

**Laboratory** — `POST /lab/requests` `{branchId*, patientId*, doctorId*, consultationId?, testIds*[] (≤40), notes?}` → `LabRequestDto`;
`GET /lab/requests?branchId=&status=&patientId=&doctorId=&technicianId=&from=&to=&page=&size=` → `PageResponse<LabRequestSummaryDto>`;
`GET /lab/requests/{id}` → `LabRequestDto`;
`POST /lab/requests/{id}/collect-sample`, `/complete` no body → `LabRequestDto`;
`POST /lab/requests/{id}/assign` `{technicianId*}` → `LabRequestDto`;
`PUT /lab/requests/{id}/results` `{items*[{itemId*, resultValue*, resultUnit?, referenceRange?, flag?}]}` → `LabRequestDto`;
`POST /lab/requests/{id}/verify` (`LAB_VERIFY`), `/release` (`LAB_RELEASE`) no body → `LabRequestDto`;
`POST /lab/requests/{id}/cancel` `{reason*}` → `LabRequestDto`;
`GET /lab/patients/{patientId}/history` → `List<LabRequestSummaryDto>`;
`GET /lab/tests?branchId=&category=&active=&search=&page=&size=` → `PageResponse<LabTestDto>`;
`POST /lab/tests` / `PUT /lab/tests/{id}` `{code*, name*, category*, unit?, referenceRange?, price* (≥0), branchId?, active?}` → `LabTestDto`;
`PATCH /lab/tests/{id}/status` `{active*}` → `LabTestDto`.

**HR** — `GET /hr/employees?branchId=&departmentId=&status=&search=&page=&size=` → `PageResponse<EmployeeDto>`;
`POST /hr/employees` / `PUT /hr/employees/{id}` `{branchId*, userId?, fullName*, gender?, dateOfBirth? (@Past), phone?, email?, departmentId?, designation?, employmentStatus?, joiningDate*, salary?, active?}` → `EmployeeView` (`EmployeeDetailDto` only with `SALARY_READ`);
`GET /hr/employees/{id}` → `EmployeeView`;
`PATCH /hr/employees/{id}/status` `{status*}` → `EmployeeView`;
`GET /hr/employees/{id}/attendance?from=&to=` → `List<AttendanceDto>`;
`GET /hr/summary?branchId=` → `HrSummaryDto`;
`GET /hr/attendance?branchId=&date=&employeeId=&page=&size=` → `PageResponse<AttendanceDto>`;
`POST /hr/attendance` `{employeeId*, date*, checkIn?, checkOut?, status*, notes?}` → `AttendanceDto`;
`POST /hr/attendance/bulk` `{records*[] (≤100)}` → `AttendanceBulkResult {created, skipped, records}`;
`GET /hr/leaves?branchId=&status=&employeeId=&page=&size=` → `PageResponse<LeaveRequestDto>`;
`POST /hr/leaves` `{employeeId*, leaveType*, startDate*, endDate*, reason?}` → `LeaveRequestDto`;
`POST /hr/leaves/{id}/approve` | `/reject` optional `{note?}` → `LeaveRequestDto`;
`POST /hr/leaves/{id}/cancel` no body → `LeaveRequestDto`.

**Notifications** — `GET /notifications?unreadOnly=false&page=&size=` → `PageResponse<NotificationDto>`;
`GET /notifications/unread-count` → `UnreadCountDto {count}`;
`POST /notifications/{id}/read` no body → `NotificationDto`;
`POST /notifications/read-all` no body → `ReadAllResult {markedRead}`.

**Documents** — `POST /documents` `multipart/form-data`: `file*`, `entityType*`, `entityId?`, `category*`, `branchId?` → `DocumentDto`;
`GET /documents?entityType=&entityId=&branchId=&page=&size=` → `PageResponse<DocumentDto>`;
`GET /documents/{id}/download` → raw bytes, `Content-Disposition: attachment` (no envelope);
`DELETE /documents/{id}` → `Void` (soft delete).

**Reports** — `GET /reports/organization?from=&to=` → `SuperAdminDashboardDto`;
`GET /reports/branch?branchId=&from=&to=` → `BranchDashboardDto`;
`GET /reports/branch-comparison?from=&to=` → `List<BranchComparisonRow>`;
`GET /reports/patients-monthly?branchId=&months=12` (clamped 1–36) → `List<MonthlySeriesPoint>`;
`GET /reports/revenue-monthly?branchId=&months=12` (clamped 1–36) → `List<MonthlySeriesPoint>`;
`GET /reports/appointment-status?branchId=&from=&to=` → `List<AppointmentStatusCount>`;
`GET /reports/department-activity?branchId=&from=&to=` → `List<DepartmentActivityRow>`;
`GET /reports/financial?branchId=&from=&to=` → `FinancialSummaryDto`;
`GET /reports/audit-summary?branchId=&from=&to=` → `List<AuditActionCount>`.

Interactive check: `GET /swagger-ui.html` renders this catalogue from the live annotations and
`GET /api-docs` serves the OpenAPI document; both are generated by springdoc from the same
controllers listed above (disabled under the `prod` profile unless `API_DOCS_ENABLED=true`, §1).

---

## 8. Contract deviations

Recorded here rather than fixed, because this document does not change code. Line references are
to the current tree.

1. **Three modules in the architecture have no controllers.** `docs/system-architecture.md`
   declares route roots `/api/v1/pharmacy`, `/api/v1/inventory` and `/api/v1/billing`. No class in
   those packages carries `@RestController`. This contradicts both that document and the
   `docs/build-contract.md` rule 4 (`Class-level @RequestMapping("/api/v1/<module>")`) for those
   lanes. The module list in the documentation request assumed endpoints that do not exist; they
   are not documented as if they did.
2. **No CSV export.** `docs/system-architecture.md` describes the report module as
   "Read-only aggregates and CSV export". No endpoint emits CSV; every report returns JSON.
3. **Department root differs from the architecture table.** The architecture table lists
   `/api/v1/departments`. Collection reads and creates are actually mapped under
   `/api/v1/branches/{branchId}/departments`; only `PUT /api/v1/departments/{id}` and
   `PATCH /api/v1/departments/{id}/status` live under `/api/v1/departments`.
4. **The filter-chain 401 is not the standard envelope.** `SecurityConfig` writes
   `{"success":false,"error":{"code":"AUTHENTICATION_FAILED","message":"Authentication required"},"data":null}`
   with no `timestamp`, whereas every other response is produced by `ApiResponse` and includes one.
   A client that parses `timestamp` must tolerate its absence on this one path.
5. **Create status codes are inconsistent.** `POST /organizations`, `/branches`,
   `/branches/{id}/departments` and `/users` return `201`; `POST /patients`, `/doctors`,
   `/appointments`, `/consultations`, `/lab/requests`, `/lab/tests` and `/hr/**` return `200`.
   `docs/build-contract.md` does not require 201, so this is an internal inconsistency rather than
   a contract breach — but generated clients will differ.
6. **`GET /api/v1/lab/tests` accepts `branchId` for an organization-wide catalog.**
   `lab_tests.branch_id` is nullable and the unique key is `(organization_id, code)`. The filter is
   harmless but implies branch ownership the data model does not have.
7. **Document listing is not branch-restricted when `branchId` is omitted.**
   `DocumentService.list` filters on `organization_id` only. Metadata for documents in branches the
   caller cannot access is returned; the bytes remain protected because
   `download` calls `assertDocumentAccess` first. Full analysis in
   [branch-data-isolation.md](branch-data-isolation.md#6-documents-and-attachments).
8. **Password minimums disagree.** `CreateUserRequest.password` is `@Size(min = 8, max = 72)`;
   `ChangePasswordRequest.newPassword` is `@Size(min = 10, max = 100)`. A user can be created with
   an 8-character password but cannot set an 8-character password later.
9. **Swagger is unauthenticated when enabled.** `/swagger-ui.html`, `/swagger-ui/**` and
   `/api-docs/**` are in the permit-all list while enumerating the full permission model.
   Intentional for development; the `prod` profile disables both by default
   (`API_DOCS_ENABLED=false`, `application-prod.yml`), and any non-prod deployment must block
   them at the edge.
