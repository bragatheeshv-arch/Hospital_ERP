# Authentication and authorization

How a caller proves identity, how the server decides what that identity may do, and what each
credential can and cannot reach. Everything here is taken from `auth/`, `security/`, `config/` and
the `user` / `role` packages; where the code and the comments disagree, the code is described and
the disagreement is named.

---

## 1. The model in one page

| Concern | Implementation |
|---|---|
| Primary credential | Email + password, exchanged at `POST /api/v1/auth/login` |
| Password hash | BCrypt, cost 12 (`SecurityConfig.passwordEncoder`) |
| Access credential | JWT, HMAC-SHA256, 15-minute TTL, sent as `Authorization: Bearer` |
| Refresh credential | Opaque 64-byte random token, SHA-256 hashed at rest, 7-day TTL, `HttpOnly` cookie |
| Session state | None on the server for access tokens (`SessionCreationPolicy.STATELESS`); principals are rebuilt from the database per request |
| Authorization | RBAC: user → roles → permissions; `@PreAuthorize("hasAuthority('...')")` per endpoint |
| Data scope | Organization (from `users.organization_id`) + branch (`user_branch_assignments`) |
| Lockout | 5 failed attempts → 15-minute lock |
| Audit | Every authentication event and every mutating endpoint writes an `audit_logs` row |

The two credentials are deliberately asymmetric. The access token is short-lived, stateless and
carries no authority of its own. The refresh token is long-lived, stateful, revocable and never
touches JavaScript.

---

## 2. Access token

### 2.1 Issue

`JwtService.issueAccessToken(UserPrincipal)`:

```json
{
  "iss": "medical-erp",
  "sub": "branchadmin@mederp.dev",
  "uid": 3,
  "org": 1,
  "roles": ["BRANCH_ADMIN"],
  "iat": 1765441243,
  "exp": 1765442143
}
```

- Algorithm: HMAC-SHA256 via `io.jsonwebtoken` 0.12.6. Key bytes come from
  `JwtService.resolveKeyBytes(app.security.jwt.secret)` and must reach at least 32 bytes
  (256 bits), or startup fails with `IllegalStateException`.
- TTL: `app.security.jwt.access-token-ttl`, default `PT15M`. `LoginResponse.expiresInSeconds`
  reports the same value.
- Claims carry **no permissions and no branch ids**. `roles` is informational; authority is never
  read from the token.

Secret interpretation is deterministic, in this order (`JwtService.resolveKeyBytes`):

1. If the trimmed value is **canonical standard Base64** (padded, length divisible by 4, and
   re-encoding the decoded bytes reproduces the input exactly) and decodes to ≥32 bytes, the
   **decoded bytes** are the HMAC key. This is the recommended form:
   `JWT_SECRET=$(openssl rand -base64 48)`.
2. Otherwise the value's raw UTF-8 bytes are the key, with a startup `WARN` (the log line states
   the byte count and mode, never the secret). A raw passphrase that happens to be canonical
   Base64 decoding to ≥32 bytes is therefore decoded under rule 1 — operators must not rely on
   the fallback for values they also use as passphrases elsewhere.
3. If neither interpretation yields ≥32 bytes, startup fails.

Only standard (not URL-safe) Base64 is recognised. Switching the secret format rotates the
signing key and invalidates outstanding access tokens; refresh tokens are unaffected because
they are opaque and DB-backed. See
[security-and-privacy.md](security-and-privacy.md#4-required-before-production).

### 2.2 Validation, per request

`JwtAuthenticationFilter` runs before `UsernamePasswordAuthenticationFilter`:

1. Read `Authorization`; require the `Bearer ` prefix; skip if a context already exists.
2. `JwtService.parseSubject`: verify signature, require issuer `medical-erp`, check expiry.
   Any `JwtException`/`IllegalArgumentException` → `null` → anonymous.
3. Resolve the subject (email) through `AppUserDetailsService.loadUserByUsername`, which loads the
   user with roles and permissions plus active branch assignments and builds a fresh
   `UserPrincipal`.
4. Authenticate only if `details.isEnabled()` **and** `details.isAccountNonLocked()`.
5. Any runtime failure (deleted user, unknown subject) is swallowed; the request stays anonymous and
   the entry point returns `401`.

Three consequences worth designing around:

- **Authority is re-read from the database on every request.** Revoking a role, removing a branch
  assignment, disabling an account or locking it takes effect on the next request, not when the
  token expires. This is why `PUT /api/v1/roles/{id}/permissions` needs no token invalidation.
- **Every authenticated request performs at least one user load with roles and assignments.** There
  is no cache. At high request rates this is the dominant database read pattern.
- **Logout does not invalidate access tokens.** `POST /auth/logout` revokes the refresh token only.
  A stolen access token keeps working until `exp`. The kill switches that do work are disabling the
  account (`PATCH /users/{id}/status`) or locking it, because the filter re-checks both.

### 2.3 Storage on the client

The access token is returned in the response body, not in a cookie. The frontend contract in
`docs/build-contract.md` expects it in memory and attached as a header. There is no server-side
constraint on where the SPA keeps it; storing it in `localStorage` widens the XSS blast radius to
the full 15-minute window, which is a client decision this backend cannot enforce.

---

## 3. Refresh token

### 3.1 Shape and storage

`AuthService.issueRefreshToken`:

- 64 bytes from `SecureRandom`, Base64 URL-encoded **without padding** → 86 characters.
- Only `SHA-256(raw)` in lowercase hex is stored (`refresh_tokens.token_hash`, `VARCHAR(128)`,
  unique). The raw value exists in exactly two places: the `Set-Cookie` header and the client.
- Row also stores `expires_at` (`now + P7D`), `user_agent` (truncated to 250), `ip_address`
  (truncated to 60), `revoked_at`, `replaced_by_hash`.
- Opportunistic purge: every issue deletes rows whose `expires_at` is more than one day in the past.

Cookie construction (`AuthController.refreshCookie`):

| Attribute | Value |
|---|---|
| Name | `app.security.jwt.refresh-cookie-name`, default `merp_refresh` |
| `HttpOnly` | always `true` |
| `Secure` | `app.security.jwt.cookie-secure`, default `false` (dev) |
| `SameSite` | `app.security.jwt.cookie-same-site`, default `Lax` |
| `Path` | hard-coded `/api/v1/auth` |
| `Max-Age` | `app.security.jwt.refresh-token-ttl`, default 7 days; `0` on logout |

`Path=/api/v1/auth` means the browser sends the cookie only to `/login`, `/refresh` and `/logout`.
No other endpoint can receive it, including by accident through a proxy rewrite.

### 3.2 Rotation and reuse detection

```mermaid
sequenceDiagram
    participant C as Client
    participant A as AuthController
    participant S as AuthService
    participant DB as refresh_tokens

    C->>A: POST /auth/refresh (cookie merp_refresh)
    A->>S: refresh(raw, request)
    S->>DB: findByTokenHash(SHA-256(raw))
    alt hash unknown
        S-->>C: 401 TOKEN_INVALID
    else row inactive (revoked or expired)
        S->>DB: revoke every active token for that user
        S-->>C: 401 TOKEN_EXPIRED
    else row active
        S->>DB: revoked_at = now
        S->>DB: insert new row (new raw hash, new expiry)
        S->>DB: replaced_by_hash = SHA-256(new raw)
        S-->>C: 200 LoginResponse + Set-Cookie(new raw)
    end
```

Properties of this design:

- **Single use.** A refresh token that has been used is dead. Two browser tabs refreshing at the
  same moment race: the loser presents an inactive token, which is treated as reuse.
- **Family revocation.** Reuse revokes every active token for the user, not just the presented one.
  The legitimate user is forced to log in again. The reuse itself writes **no** audit row — only
  successful refreshes are audited as `TOKEN_REFRESH` — so the forensic evidence is the
  `revoked_at` / `replaced_by_hash` mutation on the token rows, not an `audit_logs` entry.
- **No absolute session lifetime.** Rotation issues a new 7-day token each time. An attacker who
  refreshes at least once a week, and whose use does not collide with the legitimate client, keeps
  the session alive indefinitely. There is no "session started at" ceiling.
- **Race cost.** Because both tabs share one cookie jar, concurrent refreshes are a real source of
  false reuse detection; the resulting whole-user revocation is safe but disruptive.
- **Revocation is a full table scan in memory.** `revokeAllForUser` calls
  `refreshTokenRepository.findAll()` and filters by user in Java. Correct, but O(all tokens) per
  invocation — a problem at scale.
- **Reuse of an expired (not revoked) token** also enters the reuse branch, because
  `isActive()` is `revokedAt == null && expiresAt.isAfter(now)`. Both conditions collapse into
  `TOKEN_EXPIRED`.

### 3.3 Logout

`POST /api/v1/auth/logout` reads the cookie, revokes that one row, audits `LOGOUT`, and sets the
cookie to empty with `Max-Age=0`. Missing cookie → success, no audit. Other sessions of the same
user are unaffected. An "all devices" logout exists only as a side effect of password change or
reuse detection.

---

## 4. Login, lockout and failure behaviour

`AuthService.login` order of operations is not the obvious one, and the order matters:

| Step | Check | Failure |
|---|---|---|
| 1 | User exists by email (case-insensitive) | `401 INVALID_CREDENTIALS`; audit `LOGIN_FAILED`, null user |
| 2 | `locked_until` is null or in the past | `423 ACCOUNT_LOCKED`; audit with user id |
| 3 | BCrypt matches | Increment `failed_login_attempts`; at the threshold set `locked_until` and reset the counter to 0; `401 INVALID_CREDENTIALS` |
| 4 | `enabled = 1` | `403 ACCOUNT_DISABLED` |
| 5 | Success | Reset attempts and `locked_until`, stamp `last_login_at`, issue tokens, audit `LOGIN_SUCCESS` |

Consequences:

- **Lockout is checked before the password.** A locked account returns `423` even with the correct
  password, so the lock cannot be bypassed by retrying.
- **The counter resets when the lock is set.** After 15 minutes the user has 5 fresh attempts; the
  lock is not extended by activity during the lock.
- **A disabled account reveals its state only to a caller who knows the password.**
  Wrong password on a disabled account returns `401`, not `403`. That is the correct trade — it
  prevents an unauthenticated attacker from enumerating disabled accounts — but it means the
  `ACCOUNT_DISABLED` code is not a reliable signal of "this email exists".
- **Unknown email and wrong password are indistinguishable** (`401 INVALID_CREDENTIALS`, same
  message).
- **Lockout is per account, not per source address.** There is no IP rate limit, no CAPTCHA, no
  progressive delay. An attacker can lock every known account with 5 requests each; that is a
  denial-of-service vector, recorded in [security-and-privacy.md](security-and-privacy.md#6-threat-model).

Configuration: `app.security.login.max-failed-attempts` (5), `app.security.login.lockout-duration`
(`PT15M`). Both are read into `AuthService` with `@Value`; changing them requires a restart.

---

## 5. Passwords

| Rule | Where | Value |
|---|---|---|
| Hash | `SecurityConfig` | BCrypt, cost 12 |
| Minimum length on create | `CreateUserRequest.password` | 8 |
| Maximum length on create | `CreateUserRequest.password` | 72 |
| Minimum length on change | `ChangePasswordRequest.newPassword` | 10 |
| Maximum length on change | `ChangePasswordRequest.newPassword` | 100 |
| Must differ from current | `AuthService.changePassword` | enforced (BCrypt match check) |
| Current password required | `ChangePasswordRequest.currentPassword` | `@NotBlank`, verified |
| Complexity classes, breach list, history | — | not implemented |

The 8-vs-10 mismatch is real: an administrator can create an account with an 8-character password,
but that user cannot later set an 8-character password through `/change-password`. The create path is
the weaker one and is the path that should be raised.

BCrypt's 72-byte input limit is why the create maximum is 72. The change maximum of 100 exceeds it;
BCrypt silently truncates past 72 bytes for both, so a 100-character password is only as strong as
its first 72 bytes. Neither value is wrong, but the pair is inconsistent — pick 72 for both or
pre-hash.

### 5.1 Change-password flow

```http
POST /api/v1/auth/change-password
Authorization: Bearer <accessToken>
Content-Type: application/json

{
  "currentPassword": "DevPassw0rd!",
  "newPassword": "correct horse battery staple"
}
```

Behaviour:

1. Principal must exist in the context (`401` otherwise).
2. `currentPassword` verified against the stored hash → `400 INVALID_CREDENTIALS` when wrong.
   Note the unusual pairing: the code is an authentication code on a `400`.
3. New password must not match the current hash → `400 BUSINESS_RULE_VIOLATION`.
4. Hash replaced, `must_change_password = 0`, **all** refresh tokens for the user revoked, audit
   `PASSWORD_CHANGED`.
5. Response is `{"success":true,"timestamp":"..."}`.

The caller's current access token keeps working until it expires: revocation covers refresh tokens
only.

### 5.2 `must_change_password` is advisory

`UserService.create` sets `mustChangePassword = true` for every administrator-created account. The
flag is returned by `/auth/login`, `/auth/refresh` and `/auth/me`, and cleared by
`/auth/change-password`. **No filter or `@PreAuthorize` blocks other endpoints while it is set.** A
user who ignores the prompt can use the full application with a password an administrator chose and
knows, indefinitely. If forced rotation is a requirement, it needs a server-side gate (for example a
`OncePerRequestFilter` that rejects everything except `/auth/change-password` and `/auth/me` while
the flag is set). Until then the flag is a UI hint, not a control.

---

## 6. RBAC

### 6.1 Graph

```mermaid
erDiagram
    users ||--o{ user_roles : has
    roles ||--o{ user_roles : granted_to
    roles ||--o{ role_permissions : grants
    permissions ||--o{ role_permissions : in
    users ||--o{ user_branch_assignments : scoped_to
    branches ||--o{ user_branch_assignments : scopes
    organizations ||--o{ users : owns
```

- `user_roles(user_id, role_id)` — composite primary key.
- `role_permissions(role_id, permission_id)` — composite primary key, `ON DELETE CASCADE`.
- `permissions(code)` is globally unique; `roles(code)` is globally unique.
- A user's authorities are the union of permissions across all assigned roles, plus `ROLE_<code>`
  for each role. There is no deny rule and no precedence: if any role grants a permission, the user
  has it.

`UserPrincipal.getAuthorities()` produces both forms:

```
ROLE_SUPER_ADMIN, ROLE_BRANCH_ADMIN, ..., BRANCH_READ, PATIENT_WRITE, ...
```

Controllers use `hasAuthority('<PERMISSION>')`. `hasRole(...)` would test the `ROLE_` form; no
controller uses it. Because the permission set is rebuilt per request, a role edit is effective
immediately and cannot be "cached" by a long-lived token.

### 6.2 The twelve roles

Roles and their permission sets are created by `CoreDevSeeder` (invoked by `DevSeedRunner`, which is
`@Profile("dev")`). `V1` creates empty tables. In a production profile nothing seeds them — that is a
deployment gap, not a role design choice. The codes are canonical in `RoleCodes.java`.

| Code | Name | Seeded permissions | Notable scope |
|---|---|---|---|
| `SUPER_ADMIN` | Super Administrator | 46 (all) | Cross-organization read of organizations; branch checks bypassed; cannot be granted by a non-super-admin |
| `ORGANIZATION_ADMIN` | Organization Administrator | 33 | Full tenant administration and read/oversight. Has `PATIENT_WRITE` and `DOCTOR_WRITE`, but no `APPOINTMENT_WRITE`, no `CONSULTATION_WRITE`, no `LAB_WRITE`/`LAB_VERIFY`/`LAB_RELEASE`, no `HR_WRITE`, no `SALARY_READ` |
| `BRANCH_ADMIN` | Branch Administrator | 36 | Broad write access inside assigned branches, including HR and lab verify/release. Deliberately lacks: `BRANCH_WRITE`, `ORG_*`, `ROLE_*`, `PATIENT_READ_ORG_WIDE`, `REPORT_ORG_READ`, `CONSULTATION_WRITE` (read only), `SETTINGS_WRITE` (read only), `SALARY_READ` |
| `DOCTOR` | Doctor | 12 | Patients, appointments, consultations, lab read, prescriptions read, documents, billing read |
| `RECEPTIONIST` | Receptionist | 10 | Registration, appointments, billing write, documents. No clinical write |
| `LAB_MANAGER` | Laboratory Manager | 11 | Lab read/write/verify/release, clinical read, documents, billing read |
| `LAB_TECHNICIAN` | Laboratory Technician | 6 | Lab read/write, patient read, documents |
| `PHARMACIST` | Pharmacist | 10 | Pharmacy read/write/dispense, inventory read, prescriptions read, billing write |
| `INVENTORY_MANAGER` | Inventory Manager | 7 | Inventory read/write/approve, pharmacy read, branch reports |
| `ACCOUNTANT` | Accountant | 10 | Billing read/write/discount/refund, finance reports, patient/appointment read |
| `HR_MANAGER` | HR Manager | 9 | HR read/write/approve, `SALARY_READ`, user read, branch reports, documents |
| `NURSE` | Nurse | 6 | Patient/appointment/consultation read, lab read, documents |

Two deliberate separations in the seed data:

- **`SALARY_READ` is only on `HR_MANAGER`.** Employee salary is selected in the service layer only
  when the caller holds it; `EmployeeDetailDto` omits the field otherwise.
- **`LAB_VERIFY` and `LAB_RELEASE` are separate from `LAB_WRITE`.** A technician can enter results
  but cannot verify or release them; `LAB_MANAGER` and `BRANCH_ADMIN` can.

`SUPER_ADMIN` escalation is guarded in `UserService.resolveRoles`: assigning the `SUPER_ADMIN` role
requires the caller to already hold it.

### 6.3 Permission catalogue

All 46 constants from `Permissions.java`, grouped as the seeder groups them. "Gates" names the
surface where the code is actually checked; a permission with no HTTP endpoint is marked.

| Permission | Module | Gates |
|---|---|---|
| `ORG_READ` | Organization | `GET /organizations/*` |
| `ORG_WRITE` | Organization | `POST/PUT /organizations` (create is super-admin only in the service) |
| `BRANCH_READ` | Branch | `GET /branches`, `/branches/accessible`, `/branches/{id}` |
| `BRANCH_WRITE` | Branch | `POST/PUT /branches`, `PATCH /branches/{id}/status` |
| `DEPARTMENT_READ` | Department | `GET /branches/{branchId}/departments` |
| `DEPARTMENT_WRITE` | Department | `POST /branches/{branchId}/departments`, `PUT/PATCH /departments/{id}` |
| `USER_READ` | User | `GET /users`, `/users/{id}`, `/users/{id}/branches` |
| `USER_WRITE` | User | `POST/PUT/PATCH /users`, role and branch assignment |
| `ROLE_READ` | Authorization | `GET /roles`, `/roles/{id}`, `/permissions` |
| `ROLE_WRITE` | Authorization | `PUT /roles/{id}/permissions` |
| `PATIENT_READ` | Patient | `GET /patients`, `/patients/{id}`, `/patients/{id}/timeline` |
| `PATIENT_WRITE` | Patient | `POST/PUT /patients` |
| `PATIENT_READ_ORG_WIDE` | Patient | `GET /patients/lookup` only |
| `APPOINTMENT_READ` | Appointment | `GET /appointments`, `/today`, `/{id}` |
| `APPOINTMENT_WRITE` | Appointment | `POST/PUT /appointments`, `PATCH /{id}/status` |
| `DOCTOR_READ` | Doctor | `GET /doctors`, `/{id}`, `/{id}/availability` |
| `DOCTOR_WRITE` | Doctor | `POST/PUT /doctors` |
| `CONSULTATION_READ` | Consultation | `GET /consultations/*`, `GET /prescriptions/*` (as one of two) |
| `CONSULTATION_WRITE` | Consultation | `POST/PUT /consultations`, finalize, amend, prescriptions create/update/issue/cancel |
| `LAB_READ` | Laboratory | `GET /lab/requests*`, `/lab/tests`, `/lab/patients/{id}/history` |
| `LAB_WRITE` | Laboratory | Lab request lifecycle and catalog mutations |
| `LAB_VERIFY` | Laboratory | `POST /lab/requests/{id}/verify` |
| `LAB_RELEASE` | Laboratory | `POST /lab/requests/{id}/release` |
| `PHARMACY_READ` | Pharmacy | `GET /prescriptions` (as one of two), `/prescriptions/pending-dispense` |
| `PHARMACY_WRITE` | Pharmacy | **No endpoint.** Reserved for the unwritten pharmacy controller |
| `PHARMACY_DISPENSE` | Pharmacy | **No endpoint.** Dispensing services exist; nothing maps them |
| `INVENTORY_READ` | Inventory | **No endpoint** |
| `INVENTORY_WRITE` | Inventory | **No endpoint** |
| `INVENTORY_APPROVE` | Inventory | **No endpoint** |
| `BILLING_READ` | Billing | **No endpoint.** Seeded so clinical roles can see billing once it exists |
| `BILLING_WRITE` | Billing | **No endpoint** |
| `BILLING_DISCOUNT` | Billing | **No endpoint** |
| `BILLING_REFUND` | Billing | **No endpoint** |
| `FINANCE_REPORT_READ` | Finance | **No endpoint** (`/reports/financial` is gated by `REPORT_BRANCH_READ`) |
| `HR_READ` | HR | `GET /hr/employees*`, `/hr/attendance`, `/hr/leaves`, `/hr/summary` |
| `HR_WRITE` | HR | Employee, attendance and leave mutations; leave cancel |
| `HR_APPROVE` | HR | `POST /hr/leaves/{id}/approve`, `/reject` |
| `SALARY_READ` | HR | Not an endpoint gate; service-level field filter on employee responses |
| `REPORT_BRANCH_READ` | Reports | Branch dashboard, monthly series, status/activity/financial/audit reports |
| `REPORT_ORG_READ` | Reports | `GET /reports/organization`, `/reports/branch-comparison` |
| `NOTIFICATION_READ` | Notification | All four notification endpoints |
| `AUDIT_READ` | Audit | `GET /audit-logs` |
| `DOCUMENT_READ` | Document | `GET /documents`, `GET /documents/{id}/download` |
| `DOCUMENT_WRITE` | Document | `POST /documents`, `DELETE /documents/{id}` |
| `SETTINGS_READ` | Settings | `GET /settings` |
| `SETTINGS_WRITE` | Settings | `PUT /settings/{key}` |

Ten permissions are defined, seeded onto roles and enforced nowhere, because their modules have no
controllers: `PHARMACY_WRITE`, `PHARMACY_DISPENSE`, `INVENTORY_READ`, `INVENTORY_WRITE`,
`INVENTORY_APPROVE`, `BILLING_READ`, `BILLING_WRITE`, `BILLING_DISCOUNT`, `BILLING_REFUND`,
`FINANCE_REPORT_READ`. `PHARMACY_READ` is the exception — it gates the prescription endpoints. This
is the authorization half of the missing-controller gap documented in
[api-documentation.md](api-documentation.md#7-modules-without-an-http-surface).

### 6.4 Why hiding a button is not authorization

The frontend receives `permissions` and `roles` in `LoginResponse.user` and uses them to hide
navigation. That is usability, not security:

- The permission list is client-side data. Anyone can edit the response in devtools, replay a
  request from a script, or call the API directly with `curl`. None of that changes the server's
  decision, because `@PreAuthorize` evaluates authorities rebuilt from the database.
- Branch scoping is not in the permission list at all. `branchIds` is a separate claim, and the
  service-layer guard is what enforces it. A user who can see the "Patients" menu still cannot read
  another branch's patient by id.
- UI logic cannot distinguish "this record is in another branch" from "this record does not exist".
  The server can, and returns `403 BRANCH_ACCESS_DENIED`.

The correct rule for the frontend: hide what the user cannot use, but assume every request will be
made anyway. The backend is written that way.

---

## 7. Branch assignment model

Two things combine, and only one of them is a permission:

| Mechanism | Table / column | Effect |
|---|---|---|
| Home branch | `users.home_branch_id` | Default write target when no branch is named; always added to the principal's branch set |
| Assignment | `user_branch_assignments(user_id, branch_id, assignment_role, active)` | Additional branches the user may operate in; only `active = 1` rows count |
| Organization | `users.organization_id` | Hard tenant boundary; never derived from a request |

`UserPrincipal` builds `branchIds` as:

```java
assignments.stream().filter(UserBranchAssignment::isActive)
           .map(a -> a.getBranch().getId())
           .collect(...);          // plus homeBranchId if non-null
```

Rules and limits:

- **One row per (user, branch):** `uk_uba_user_branch`. Re-assignment is an update, not a second row.
- **`assignment_role` is decorative.** It is written by `UserService.create` as the alphabetically
  first role code, exposed in `UserBranchAssignmentDto`, and **never read by any authorization
  decision**. Permissions are user-global; there is no per-branch role. A receptionist in BR-NORTH
  and BR-EAST has identical permissions in both.
- **Home branch implies access.** A user with `home_branch_id` set can access that branch even with
  no assignment row. Removing an assignment does not remove access while the home branch points at
  it.
- **No assignments and no home branch** → every branch-scoped write fails with
  `403 ACCESS_DENIED` ("No branch assigned to your account") via `requireDefaultBranch()`. Reads
  that filter by `branchIds` simply return nothing.
- **`SUPER_ADMIN` bypasses the branch check** in `canAccessBranch` (and
  `assertOrganizationAccess` returns early for it too), but org-scoped list SQL still confines a
  super-admin to their home organization unless the service explicitly widens scope.
  See [branch-data-isolation.md](branch-data-isolation.md#5-super-admin-is-a-branch-bypass-not-a-tenant-bypass).

Management endpoints: `PUT /api/v1/users/{id}/branches` replaces the assignment set;
`GET /api/v1/users/{id}/branches` reads it. Both require `USER_WRITE` / `USER_READ` and every branch
id in the request must be inside the caller's own scope.

---

## 8. What a compromised credential can do

### 8.1 Stolen access token (JWT)

| Capability | Result |
|---|---|
| Call any endpoint the user's **current** permissions allow | Yes, until `exp` (≤15 min) |
| Exceed the user's permissions | No — authorities are loaded from the database per request |
| Reach a branch the user is not assigned to | No — `assertBranchAccess` uses the reloaded assignments |
| Survive account disable or lock | No — the filter checks `isEnabled()` and `isAccountNonLocked()` |
| Survive role removal or branch unassignment | No — next request reloads the principal |
| Survive logout | Yes — logout revokes refresh tokens only |
| Mint new tokens | No — no refresh capability |

### 8.2 Stolen refresh token (cookie)

| Capability | Result |
|---|---|
| Mint access tokens for that user | Yes, while the row is active |
| Choose which user to be | No — the row is bound to `user_id` |
| Escalate permissions | No — tokens carry no authority; the principal is rebuilt |
| Reach other branches | No — same reload |
| Survive a password change | No — change-password revokes all tokens |
| Survive deliberate reuse detection | No — presenting an already-rotated token revokes the whole family |
| Survive indefinite silent use | **Yes** — rotation has no absolute lifetime; refreshing weekly keeps it alive |
| Be extracted from JavaScript | No — `HttpOnly` |
| Be sent to a non-auth endpoint | No — `Path=/api/v1/auth` |
| Be sent cross-site | Only if `SameSite` is set to `None`; default `Lax` blocks cross-site POST |

The realistic compromise path is therefore not token theft but endpoint compromise
(`/auth/refresh` reachable from a hostile origin, or a proxy that logs cookies). Both are addressed
in [security-and-privacy.md](security-and-privacy.md).

---

## 9. Configuration reference

| Property | Default | Production requirement |
|---|---|---|
| `app.security.jwt.secret` | dev base64 constant | Replace with `openssl rand -base64 48` (canonical Base64 decoding to ≥32 bytes); never reuse the default |
| `app.security.jwt.access-token-ttl` | `PT15M` | Keep short; there is no access-token revocation |
| `app.security.jwt.refresh-token-ttl` | `P7D` | Consider shortening once an absolute session limit exists |
| `app.security.jwt.refresh-cookie-name` | `merp_refresh` | Any; changing it invalidates existing sessions |
| `app.security.jwt.cookie-secure` | `false` | **`true`** |
| `app.security.jwt.cookie-same-site` | `Lax` | `Lax` or `Strict`; never `None` without CSRF tokens |
| `app.security.cors.allowed-origins` | `http://localhost:5173` | Exact production origin(s) |
| `app.security.login.max-failed-attempts` | `5` | Keep; add IP-level rate limiting separately |
| `app.security.login.lockout-duration` | `PT15M` | Keep or raise |
| `app.seed.enabled` | `true` | `false` outside dev (the runner is `@Profile("dev")` anyway) |

---

## 10. Known weaknesses

Named here so they are not discovered in production:

1. **No server-side enforcement of `must_change_password`.** Advisory flag only (§5.2).
2. **No absolute refresh-session lifetime.** Rotation can continue forever (§3.2).
3. **No access-token revocation list.** Logout does not kill a stolen JWT (§2.2).
4. **Password policy is length-only.** No breach-list check, no complexity, no history; create
   minimum (8) is below change minimum (10) (§5).
5. **No rate limiting on `/auth/login`.** Account lockout is the only brake, and it doubles as a
   denial-of-service lever (§4).
6. **`revokeAllForUser` is a full-table scan in memory** (§3.2).
7. **No MFA, no SSO, no session management UI.** A user cannot see or revoke their own sessions.
8. **Roles are seeded only under the `dev` profile.** A production bootstrap for roles and
   permissions does not exist in code.
9. **JWT secret format is key-rotating.** Canonical Base64 (≥32 decoded bytes) is decoded;
    anything else ≥32 UTF-8 bytes is used raw with a startup warning (§2.1). Mixing formats
    between deployments silently invalidates access tokens.
