# Security and privacy

What this codebase actually implements, what it does not, and what must happen before it touches
real patient data. Technical detail lives in
[authentication-and-authorization.md](authentication-and-authorization.md) (credentials, RBAC) and
[branch-data-isolation.md](branch-data-isolation.md) (tenant/branch scoping); this document
collects the security posture in one place and separates shipped controls from obligations that
no amount of application code can discharge on its own.

---

## 1. No compliance claim

**No regulatory certification is claimed for this system. No compliance claim of any kind is
made.**

The presence of encryption, access control, audit logging, or any other control described below
does not constitute certification under HIPAA, GDPR, or any other regime, and must not be
represented to customers, patients, auditors, or regulators as doing so. Whether HIPAA, GDPR,
UK GDPR/Data Protection Act, Indian DPDP Act, or a state/provincial health-privacy law applies
depends on who the operator is, where patients and servers are, and what contracts (`covered
entity`, `business associate`, `processor`/`controller`) are in force — determinations for
qualified legal counsel, not for this codebase.

Accordingly, the following are **required pre-production reviews/processes**, owned by the
deploying organisation, not features this document asserts as satisfied:

- Legal review of applicable regimes and of the organisation's role in each (covered entity /
  business associate; controller / processor), including which regime governs which deployment.
- Business Associate Agreements (HIPAA) or data-processing agreements (GDPR) executed with every
  vendor that creates, receives, maintains, or transmits personal/health data on the operator's
  behalf — hosting, database, backups, email/SMS/notification providers, support tooling.
- Lawful-basis and consent analysis: consent capture, withdrawal handling, and patient-rights
  workflows (access, rectification, erasure/restriction where applicable, portability, objection)
  implemented as operational procedures, with the application changes they require identified.
- Data-processing records, data-flow mapping, and a data protection impact assessment where the
  regime requires one.
- Retention schedules per data class (clinical records, audit logs, refresh tokens, backups,
  documents) with enforced disposal; no retention job exists in this codebase today (§5).
- Encryption at rest for the database, document storage, and backups, with key management owned
  outside the application (§4) — the application performs no at-rest encryption of its own
  beyond hashing credentials (§2).
- A breach/incident process: detection, containment, forensic preservation, decision authority,
  and notification timelines per applicable law, rehearsed before go-live. Notification duties
  (e.g. 72-hour supervisory-authority notification under GDPR where applicable; HIPAA breach
  notification rules) are legal determinations, not code properties.
- An independent penetration test and vulnerability assessment of the deployed system (§4).
- Audit-log retention, protection from tampering, and periodic review procedures (§5): the code
  writes audit rows; how long they are kept, who may read them, and how they are protected
  against administrator tampering are deployment decisions.

If any of the above has not happened, the correct statement to any stakeholder is: *the system
has security controls enumerated in §2 and open obligations enumerated in §4; its compliance
status is not claimed.*

## 2. Implemented controls

Implemented in code, verifiable at the cited locations. This list describes mechanisms only; it
is not a compliance mapping.

### 2.1 Authentication and session security

| Control | Implementation |
|---|---|
| Password storage | BCrypt cost 12 (`config/SecurityConfig.passwordEncoder`). Plaintext passwords are never stored or logged |
| Access token | JWT, HMAC-SHA256, issuer `medical-erp`, TTL 15 min (`PT15M`), claims `sub` (email), `uid`, `org`, `roles` — **no permissions, no branch ids** (`security/JwtService`). 15-minute TTL is the exposure bound for a leaked token |
| JWT secret handling | Canonical Base64 decoding to ≥32 bytes is used as the key; otherwise raw UTF-8 ≥32 bytes with a startup WARN; <32 bytes fails startup (`JwtService.resolveKeyBytes`, §2.1 of auth doc). The secret is read only from `app.security.jwt.secret` / env `JWT_SECRET`; it is never logged |
| Refresh token | Opaque 64-byte `SecureRandom` value (86-char base64url); only its SHA-256 hex digest is stored (`refresh_tokens.token_hash`, unique). 7-day TTL, rotation on every use, `replaced_by_hash` chaining, **reuse detection**: presenting a revoked/expired token revokes all of the user's tokens (`auth/AuthService.refresh`, §3.2 of auth doc) |
| Refresh cookie | `HttpOnly` always, `Path=/api/v1/auth`, `SameSite` configurable (default `Lax`), `Secure` from config (`false` dev default, `true` under prod profile). Never readable by JavaScript; never sent to non-auth endpoints |
| Login throttling | Per-account lockout: 5 failed attempts → `locked_until = now + 15 min`; lock checked before password; counter resets when the lock is set. 423 `ACCOUNT_LOCKED` while locked. **No IP rate limit exists** (§6) |
| Stateless sessions | `SessionCreationPolicy.STATELESS`; the principal (roles, permissions, branch assignments, enabled/locked state) is reloaded from the database on every request (`security/AppUserDetailsService`), so role revocation, branch unassignment, disable, and lock take effect on the next request without token invalidation |
| Password change | Current password verified, reuse rejected, `mustChangePassword` cleared, **all** refresh tokens revoked. `mustChangePassword` itself is advisory only — no endpoint is gated on it (§6) |

### 2.2 Authorization and tenant isolation

| Control | Implementation |
|---|---|
| Endpoint authorization | `@EnableMethodSecurity` + `@PreAuthorize("hasAuthority('<PERMISSION>')")` on every controller method except `GET /auth/me` and `POST /auth/change-password` (authenticated-only). Denial → `403 ACCESS_DENIED` before the service runs |
| RBAC model | Users → roles → permissions; union semantics, no deny rules; 12 seeded roles, 46 permission codes (`role/entity/RoleCodes`, `Permissions`, `common/seed/CoreDevSeeder` — dev profile only, §4) |
| Branch isolation | `SecurityUtils.assertBranchAccess` choke point + `branch_id IN (principal assignments)` list predicates (`branch-data-isolation.md`). Client-supplied `branchId` is always re-validated server-side |
| Tenant isolation | `users.organization_id` is the root scope; `assertOrganizationAccess` on single-row paths; org predicate on list SQL. `SUPER_ADMIN` exceptions are enumerated in `branch-data-isolation.md §5` |
| Field-level control | Employee `salary` materialises only for callers holding `SALARY_READ`; non-holders sending a salary on create/update are rejected (§3.16 of api doc) |
| Service-layer defence in depth | Document service re-checks `DOCUMENT_READ`/`DOCUMENT_WRITE` inside the service (not only `@PreAuthorize`), so non-HTTP callers inherit the same rules. Other services rely on controller annotation + principal-based predicates |

### 2.3 Transport, browser, and input controls

| Control | Implementation |
|---|---|
| Stateless CSRF posture | CSRF protection is disabled in `SecurityConfig` **because** API authentication is the `Authorization` header (not a cookie) and the one cookie (refresh) is `HttpOnly`, `Path=/api/v1/auth`, `SameSite=Lax` (configurable). This is a deliberate, documented trade-off in the code comment — if `SameSite` is ever relaxed to `None`, CSRF tokens become mandatory (§4) |
| CORS | Explicit allow-list from `app.security.cors.allowed-origins` (comma-separated, exact origins), methods GET/POST/PUT/PATCH/DELETE/OPTIONS, headers `Authorization, Content-Type, X-Correlation-Id, Accept`, credentials allowed, `maxAge 3600`, `X-Correlation-Id` and `Content-Disposition` exposed. No wildcard origin is accepted by the configuration code because origins are taken verbatim from the property — a `*` value would be an operator error (§4) |
| TLS | Not terminated by this application (plain HTTP on `server.port`). TLS, HSTS, and redirect policy are edge/reverse-proxy responsibilities; `cookie-secure: true` (prod) only has effect behind HTTPS |
| Validation | Bean validation on all request DTOs (`@Valid`); failures return `400 VALIDATION_FAILED` with per-field messages, no stack traces (`server.error.include-message/stacktrace: never`, fixed strings in `GlobalExceptionHandler`) |
| Error surface | Single envelope (`ApiResponse`); internal exception text never reaches clients; correlation id (`X-Correlation-Id`, ≤128 chars accepted, else generated UUID) is echoed and stored on audit rows for joinability |
| Swagger/OpenAPI | `/swagger-ui.html` and `/api-docs` are permit-all when enabled (they enumerate the permission model — treat as sensitive). `prod` profile disables both unless `API_DOCS_ENABLED=true` |

### 2.4 Data integrity and audit

| Control | Implementation |
|---|---|
| Audit log | Single write path `AuditService` (`REQUIRES_NEW`, so an audit row survives business-transaction rollback), `audit_logs` has no `updated_at` and no write/update/delete HTTP route. Rows carry org, branch, user, email, action, entity, details (truncated 2000), correlation id, IP, timestamp |
| Audit failure handling | A failed audit persist is caught, logged at ERROR, and the business action still succeeds — availability over forensic completeness. Detection therefore depends on log monitoring (§4) |
| Immutability rules | Finalized consultations, issued prescriptions, verified/released lab requests reject edits with `409 IMMUTABLE_RECORD`; amendments create linked rows instead of overwriting |
| Documents | Allow-listed declared types (`pdf/png/jpeg/webp/text/plain`) **and** magic-byte verification; 20 MiB app limit + servlet limits; server-generated storage keys under `LocalDocumentStorageService` (`CREATE_NEW`, no overwrite); filename sanitisation (no separators, no `..`, control chars stripped); SHA-256 stored at upload and re-verified on every download; soft delete only (`deleted_at`, bytes retained) |
| Pagination bounds | List sizes clamped (100 on most, `@Max(200)` on consultations/prescriptions) — bounds response sizes, not a substitute for rate limiting |

### 2.5 What is deliberately absent

Not present, and not to be assumed: MFA/SSO, IP rate limiting or CAPTCHA, access-token
revocation list, absolute session lifetime, field-level encryption of clinical/PII columns,
database encryption configuration, backup/retention jobs, data-export/erasure workflows,
session-management UI, WebAuthn/passkeys. Each is either a §4 deployment task or a product
decision with a named owner — none is silently "on".

## 3. Configuration defaults that must change

Shipped defaults are development conveniences. A deployment that keeps any of them is running
known-credentialed infrastructure.

| Setting | Dev default | Required production value |
|---|---|---|
| `JWT_SECRET` | Fixed published dev base64 string in `application.yml` | Fresh `openssl rand -base64 48` per deployment, from a secret manager; rotate on any suspected exposure (invalidates access tokens, §2.1) |
| `DB_URL` / `DB_USERNAME` / `DB_PASSWORD` | `jdbc:mysql://localhost:3306/medical_erp`, `medical_erp` / `medical_erp_dev_only` | Managed database credentials from secret manager; least-privilege account; TLS to the database |
| `SEED_DEFAULT_PASSWORD` | `DevPassw0rd!` | Never settable to a known value in prod; seeding is `@Profile("dev")` — prod roles/permissions bootstrap does not exist yet (§4) |
| `COOKIE_SECURE` | `false` | `true` (already forced by `application-prod.yml`; keep the env var consistent) |
| `COOKIE_SAME_SITE` | `Lax` | `Lax` or `Strict`. `None` only with HTTPS + a CSRF-token design that does not exist today |
| `CORS_ALLOWED_ORIGINS` | `http://localhost:5173` | Exact production origin(s) |
| `API_DOCS_ENABLED` | n/a (dev: enabled, unauthenticated) | `false` (prod profile default). Enable only behind edge controls for a review window |
| `server.port` / TLS | Plain HTTP 8080 | Terminate TLS at the edge; redirect HTTP→HTTPS; HSTS at the edge |
| `DOCUMENT_STORAGE_ROOT` | `./storage/documents` (local disk) | Access-controlled volume or object storage with encryption at rest (§4/§5) |
| Spring profile | `dev` default in `application.yml` | `prod` (`SPRING_PROFILES_ACTIVE=prod`) |

## 4. Required before production

Engineering and operational work, in dependency order. Items are stated as verifiable
deliverables, not aspirations.

1. **Legal/regulatory review** (§1): regime determination, roles, contracts (BAAs / DPAs with
   every sub-processor), consent and patient-rights procedures, records of processing, DPIA
   where required, and an approved retention schedule. Written sign-off by counsel; this
   document is not a substitute.
2. **Secrets management**: `JWT_SECRET`, database credentials, and seed credentials moved to a
   secret manager with rotation; dev defaults (§3) absent from the deployed environment;
   startup verified to use prod values (check the JWT key-mode log line, never the secret).
3. **Transport**: TLS termination with modern ciphers, HTTP→HTTPS redirect, HSTS, and
   `COOKIE_SECURE=true`; verify the refresh cookie carries `Secure` in a production response.
4. **Encryption at rest**: database volume/disk encryption, document-storage encryption,
   encrypted backups with tested restore, and key custody/rotation owned by infrastructure.
   Confirm whether column-level encryption of specific identifiers is required by the §4.1
   review; the application currently stores clinical fields in plaintext columns.
5. **Production bootstrap**: a non-dev mechanism to create roles, permissions, and the first
   administrator. Today `CoreDevSeeder` runs only under `dev`; a prod-profile deployment has
   no seeded RBAC vocabulary. Deliver as a reviewed migration/runbook, never by promoting the
   dev seeder with its known passwords.
6. **Edge controls**: request rate limiting (especially per-IP throttling on
   `POST /auth/login` and `/auth/refresh` — lockout alone is a DoS lever, §6), WAF/reverse-proxy
   rules, blocking or authenticating `/swagger-ui/**` and `/api-docs/**`, and request-size
   limits consistent with the 20 MiB document cap.
7. **Hardening decisions**: enforce `mustChangePassword` server-side (gate all but
   `/auth/me` and `/auth/change-password` until cleared) or formally accept the risk in
   writing; add an absolute refresh-session lifetime; decide MFA scope for privileged roles
   (`SUPER_ADMIN`, `ORGANIZATION_ADMIN`, `HR_MANAGER`). None of these exist in code today.
8. **Independent penetration test** against the deployed configuration (auth, RBAC matrix in
   [branch-data-isolation.md](branch-data-isolation.md#8-test-matrix--branch-a-vs-b), file
   upload, CORS, cookie attributes), plus dependency vulnerability scanning in CI and a
   remediation SLA. Retest after fixes.
9. **Monitoring and alarming**: alert on `ACCOUNT_LOCKED` spikes, refresh-token reuse
   revocations (note: reuse writes no audit row — alarm on the `TOKEN_EXPIRED` response and on
   mass `revoked_at` updates), audit-persist failures (ERROR log in `AuditService`), 403/401
   surges, and 5xx. Ship logs off-box; protect them from app-admin tampering.
10. **Audit retention and review**: define retention per the §4.1 schedule, export/protect
    `audit_logs` (append-only storage, restricted read access), and schedule periodic review.
    The application provides the write path and a read endpoint (`AUDIT_READ`); retention,
    immutability beyond "no update route", and review cadence are operational.
11. **Backup and recovery**: scheduled, encrypted, off-site backups of the database **and**
    document storage, with a timed restore drill. Document bytes live on local disk by
    default — a database-only backup loses every attachment.
12. **Data-subject/clinical-record workflows**: procedures (and supporting application work)
    for access/export, correction, retention disposal, and breach support, tested against the
    §4.1 schedule. Soft-deleted documents retain bytes by design; disposal must be an explicit,
    audited operational step.
13. **Incident/breach runbook**: detection sources from §4.9, containment (disable accounts —
    effective next-request per §2.1 — rotate `JWT_SECRET`, revoke refresh families via password
    change or reuse), preservation of `audit_logs`/refresh-token rows as evidence, decision
    tree for statutory notification, and communications templates. Rehearse once pre-launch.
14. **Acceptance gate**: re-run the branch test matrix (§8 of branch-data-isolation.md), the
    auth-package tests, and a backup-restore drill in the production-like environment; record
    results. Close or formally risk-accept every §6 weakness that remains open.

## 5. Data handling specifics

| Data class | Handling in code | Operator obligation (§4.1 schedule) |
|---|---|---|
| Password hashes | BCrypt-12; never serialised in any DTO | — |
| Access tokens | In response body only; client keeps in memory (contract in `docs/build-contract.md`); ≤15 min validity bounds theft | Client must not persist to `localStorage` (XSS blast radius); backend cannot enforce this |
| Refresh tokens | SHA-256 digests only at rest; raw value only in the `HttpOnly` cookie; opportunistic purge of rows expired >1 day on each issue | Retention of revoked rows is evidence for reuse analysis; disposal per schedule |
| Clinical records | Plaintext columns; finalized rows immutable, amendments linked | Encryption at rest (§4.4), retention, export/erasure procedures (§4.12) |
| Documents | Local filesystem, server-generated keys, SHA-256 integrity, soft delete | Encrypted, backed-up storage (§4.4/§4.11); byte disposal on retention expiry is manual today |
| Audit logs | Append-only by application design; no retention job; persist failures logged, not fatal | Retention, tamper protection, review (§4.10) |
| Logs | Correlation id + MDC; application logs contain acting user email on audit failures | Log shipping, PII minimisation in log queries, retention per schedule |

## 6. Threat model

Actors and paths the deployed system must withstand; residual risk is stated where a control is
partial. Cross-reference: §10 of [authentication-and-authorization.md](authentication-and-authorization.md#10-known-weaknesses).

| Threat | Path | Mitigation in code | Residual |
|---|---|---|---|
| Credential stuffing / password spraying | Repeated `POST /auth/login` | BCrypt-12 verification cost; per-account lockout 5→15 min; identical `401` for unknown email vs bad password; disabled state revealed only with correct password | No IP throttling/CAPTCHA: attacker can lock out every known account with 5 requests each (availability attack), and spray slowly under the threshold. §4.6 is mandatory |
| Stolen access token | XSS in SPA, proxy/log capture of `Authorization` header | 15-min TTL; authorities reloaded per request; disable/lock kills it next-request | Usable for all permitted calls until `exp`; logout does **not** revoke it. Client-side in-memory storage is contractual, not enforced |
| Stolen refresh token | Cookie theft (requires endpoint/XSS-adjacent compromise; `HttpOnly` blocks script reads), hostile origin reaching `/auth/refresh` | Opaque, hash-only at rest, rotation + reuse family-revocation, `Path=/api/v1/auth`, `SameSite=Lax`, `Secure` in prod | No absolute lifetime: weekly rotation sustains a session indefinitely. Concurrent-tab refresh can false-positive into family revocation (safe, disruptive) |
| CSRF against refresh cookie | Cross-site POST to `/auth/refresh` or `/logout` | `SameSite=Lax` (blocks cross-site POST cookies), narrow `Path`, exact-origin CORS with credentials only for listed origins | If `SameSite=None` is ever configured without CSRF tokens, this control is gone |
| Privilege escalation | Role/permission edits, `SUPER_ADMIN` self-grant | `USER_WRITE`/`ROLE_WRITE` gated; non-super-admin cannot grant `SUPER_ADMIN` (`UserService.resolveRoles`); platform settings super-admin only | A single `ROLE_WRITE` holder can reshape any non-super role's permissions — that role is effectively tenant-admin; restrict membership accordingly |
| Cross-branch enumeration | Guessing/incrementing ids of patients, documents, lab requests | `403 BRANCH_ACCESS_DENIED` vs `404` distinguishes existence for authenticated, permission-holding callers (§3 of branch-data-isolation.md) | Existence oracle is accepted by design; ids are sequential. Mitigation is monitoring (§4.9), not opacity |
| Cross-branch metadata disclosure | `GET /documents` without `branchId`; audit null-branch rows; org-wide patient lookup | Bytes protected (assert on download); lookup gated by distinct `PATIENT_READ_ORG_WIDE` | **Known gaps** documented in branch-data-isolation.md §6/§7. Fix document list predicate; accept or scope audit null-branch visibility explicitly |
| Insider misuse within assigned branches | Authorised user abusing legitimate access | Permission checks, immutable finalized records, audit row per mutation with correlation id | Audit is detective, not preventive; persist failures are swallowed (logged). Review cadence is §4.10 |
| Malicious file upload | `POST /documents` | Type allow-list + magic bytes, size caps, generated storage keys, no execution path, SHA-256 re-verification, filename sanitisation | Declared-type checks depend on client header for the allow-list step (magic bytes are authoritative); document *content* scanning (AV) is not implemented — add at edge if threat model requires |
| SQL/command injection | Query parameters, report native SQL | JPA criteria/bind parameters throughout; report SQL uses named bind parameters (`:orgId`, `:branchId`, dates), never string-concatenated values (scope fragments are fixed literals chosen by branch, not by input) | New native queries must follow the bind-parameter pattern; covered by pen test (§4.8) |
| Token-secret compromise | Leaked env/config | ≥32-byte key enforced at startup; key-mode logged without secret material | Anyone with the secret can forge any principal's access token (principal is then reloaded from DB, so forged tokens inherit that user's real permissions/branches — they cannot exceed them). Rotate on suspicion (§4.2) |
| Denial of service | Lockout abuse, expensive lists/reports, large uploads | Lockout; page-size clamps (100/200); 20 MiB upload cap; bcrypt cost also slows login endpoint | No rate limiting anywhere (§4.6). bcrypt-12 makes unauthenticated login attempts expensive for the *server* as well — edge throttling protects both directions |

## 7. Relationship to the other documents

- Credentials, lockout arithmetic, reuse detection, role/permission catalogue:
  [authentication-and-authorization.md](authentication-and-authorization.md).
- Tenant/branch scoping, `SUPER_ADMIN` exceptions, document-list gap, branch test matrix:
  [branch-data-isolation.md](branch-data-isolation.md).
- Endpoint-level permissions and request/response shapes:
  [api-documentation.md](api-documentation.md).
- Schema (which encryption-relevant columns exist): [database-erd.md](database-erd.md).

When this document and code disagree, code wins — file the correction against this document in
the same change that alters the code.
