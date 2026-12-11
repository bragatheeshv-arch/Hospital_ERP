# Build Contract — module lanes

This file is the shared interface every backend lane codes against. It is not
documentation for humans first; it is the compile contract. Follow it exactly.

## Kernel already in place (do not modify)

- `com.medicalerp.common.persistence.BaseEntity` — id, createdAt, updatedAt. Extend it for every entity that is NOT append-only.
- `com.medicalerp.common.response.ApiResponse<T>` — `ApiResponse.ok(data)`, `ApiResponse.ok()`, `ApiResponse.error(code,msg,fields)`.
- `com.medicalerp.common.response.PageResponse<T>` — `PageResponse.from(page, mapper)`. Return type for every list endpoint: `ApiResponse<PageResponse<XDto>>`.
- `com.medicalerp.common.exception.ApiException` — factories: `notFound("X")`, `conflict(msg)`, `denied(msg)`, `branchDenied()`, `badRequest(msg)`; constructor `(ErrorCode, HttpStatus, msg)`.
- `com.medicalerp.common.audit.AuditService` — `record(new AuditService.AuditEntry(orgId, branchId, userId, userEmail, action, entityType, entityId, details, correlationId, ip))`. Constants live in `AuditActions`.
- `com.medicalerp.security.SecurityUtils` — `currentPrincipal()`, `currentUserId()`, `currentOrgId()`, `assertBranchAccess(Long)`, `assertOrganizationAccess(Long)`, `requireDefaultBranch()`, `isSuperAdmin()`.
- `com.medicalerp.security.UserPrincipal` — `getUserId()`, `getOrganizationId()`, `getRoleCodes()`, `getPermissions()`, `getBranchIds()`, `getHomeBranchId()`, `canAccessBranch(Long)`.
- `com.medicalerp.common.seed.DevSeedStep` — dev seeding contract; annotate the bean `@Profile("dev")` and `@Order(<lane order>)`.
- Entities available: `Organization`, `Branch`, `Department`, `User`, `Role`, `Permission`, `UserBranchAssignment`, `RefreshToken`, `SystemSetting`.
- Repositories available: `OrganizationRepository`, `BranchRepository`, `DepartmentRepository`, `UserRepository`, `RoleRepository`, `PermissionRepository`, `UserBranchAssignmentRepository`, `RefreshTokenRepository`, `SystemSettingRepository`.
- Permission constants: `com.medicalerp.role.entity.Permissions.*` (e.g. `PATIENT_READ`). Role constants: `RoleCodes.*`.
- Core dev seed already creates org `MHG`, branches `BR-NORTH`/`BR-EAST`/`BR-WEST`, all roles/permissions, and demo users (see `DEV-CREDENTIALS.local.md`).

## Hard rules for every lane

1. **Do not edit** pom.xml, application*.yml, V1 migration, anything under `com.medicalerp.{security,config,common,auth,organization,branch,department,role,user}` except your own new files in your lane package. Never touch another lane's package.
2. **Every branch-scoped entity** carries `organization_id` and `branch_id` (Long columns, indexed, FK to organizations/branches). No exceptions for business records.
3. **Every service method** that reads or writes branch data calls `SecurityUtils.assertBranchAccess(branchId)` first. Client-supplied branch ids are validated, never trusted. SUPER_ADMIN passes through `canAccessBranch`.
4. **Authorization** on controllers: `@PreAuthorize("hasAuthority('PATIENT_READ')")` using `Permissions` constants. Class-level `@RequestMapping("/api/v1/<module>")`.
5. **DTOs only** in controller signatures. Records for requests/responses. Jakarta validation on request records. Never return entities.
6. **Transactions**: `@Transactional` on mutating service methods. Critical flows (dispense, payment, transfer, booking) do all writes in one transaction and re-check invariants inside it.
7. **Money**: `BigDecimal` + `@Column(precision = 12, scale = 2)`. **Timestamps**: `Instant`, persisted UTC. **Dates** (appointment day): `LocalDate`. **Times**: `LocalTime`.
8. **Enums**: store as `@Enumerated(EnumType.STRING)` with `VARCHAR(40)` columns. Enum constants exactly as spec text (e.g. `SCHEDULED`, `CHECKED_IN`, `REQUIRES_NEW` not needed).
9. **Soft delete** only where history is not financial/clinical/audit; otherwise status columns. Never delete money/clinical/audit rows.
10. **Audit** every mutating endpoint via `AuditService` with the matching `AuditActions` constant.
11. **Response**: `ApiResponse<...>` always. Controllers return `ApiResponse`, never `ResponseEntity` unless setting headers.
12. **Migration ownership**: each lane writes exactly one `V<n>__<lane>_schema.sql` under `backend/src/main/resources/db/migration/` with the number assigned below, and one dev seeder in its own package. `V1` is taken. Do not create a second migration file per lane unless a follow-up addendum is required (then use the assigned `V<n>b__` suffix).
13. **Seeding**: `@Component @Profile("dev") @Order(<assigned>) class <Lane>DevSeeder implements DevSeedStep`. Idempotent: check `repository.count()` first. Resolve org/branch/users through repositories by code/email; never hardcode ids.
14. Code must compile against Java 17 (records, sealed not needed, var ok). No Lombok. No external deps beyond the pom.
15. Finish with `mvn -q -DskipTests compile` mindset: imports complete, no TODOs, no stubs, no `UnsupportedOperationException`.

## Lane migration numbers and seed order

| lane | migration | seed order |
|---|---|---|
| patients/appointments/doctors | V3__clinical_core_schema.sql | 20 |
| consultations/prescriptions | V4__consultation_schema.sql | 30 |
| laboratory | V5__laboratory_schema.sql | 40 |
| pharmacy/inventory | V6__pharmacy_inventory_schema.sql | 50 |
| billing/finance | V7__billing_schema.sql | 60 |
| hr | V8__hr_schema.sql | 70 |
| notifications/documents | V9__platform_schema.sql | 80 |
| reports | no migration | — |

## Canonical column conventions

Every table: `id BIGINT AUTO_INCREMENT PK`, `created_at DATETIME(6) NOT NULL`, `updated_at DATETIME(6) NOT NULL` (except audit_logs, which is insert-only and already exists).

Branch-scoped table skeleton:

```sql
CREATE TABLE patients (
    id BIGINT NOT NULL AUTO_INCREMENT,
    organization_id BIGINT NOT NULL,
    branch_id BIGINT NOT NULL,
    ...
    created_at DATETIME(6) NOT NULL,
    updated_at DATETIME(6) NOT NULL,
    PRIMARY KEY (id),
    KEY idx_patients_branch (branch_id),
    KEY idx_patients_org (organization_id),
    CONSTRAINT fk_patients_org FOREIGN KEY (organization_id) REFERENCES organizations (id),
    CONSTRAINT fk_patients_branch FOREIGN KEY (branch_id) REFERENCES branches (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
```

Cross-module FK policy: a lane may reference only tables that already exist in
V1 or earlier lane migrations. Reference later lanes by id column without an FK
(e.g. `consultation_id BIGINT` inside `lab_requests` is allowed but not FK to a
not-yet-created table — use the FK only when the referenced table number is lower).

## Frontend contract

Base URL from `VITE_API_BASE_URL` (default `http://localhost:8080`). All requests
`Content-Type: application/json` + `Authorization: Bearer <accessToken>`.
Response body is always `{ success, data, error, timestamp }`. On 401, attempt
one silent `POST /api/v1/auth/refresh` (cookies, `credentials: 'include'`), then retry;
if that fails, clear session and redirect to `/login`. Error toast text comes from
`error.message`. Field errors in `error.fieldErrors`.
