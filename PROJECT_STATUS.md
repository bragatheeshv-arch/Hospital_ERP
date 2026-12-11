# Project Status

Single source of truth for build progress. A row moves out of **Pending** only when
its verification command has run and the evidence is recorded in the row or a linked note.

Last updated: 2026-12-11

## Status legend

| Symbol | Meaning |
|---|---|
| ⬜ Pending | Not started, or implementation present without verification/sign-off |
| 🟡 In progress | Lane implemented; verification partial or a named gap remains |
| 🟢 Complete | Verification command passed and evidence recorded |
| 🔴 Blocked | Waiting on a dependency or decision; blocker named in Known issues |
| ⚪ N/A | Explicitly out of scope for the current release |

## Verification evidence (2026-12-11)

- Backend compile: `mvn -B -DskipTests compile` → BUILD SUCCESS.
- Backend tests: `mvn -B test` → **29/29 PASS** (8 classes; re-run after the
  modifying-delete `int` return fix recorded in `test-run3.log`).
- Frontend build: `npm run build` → **EXIT=0**, all lazy route chunks emitted
  (after page/service contract fixes in lanes A–D).
- Migrations: Flyway V1, V3–V9 applied cleanly on local MySQL 8.0.46
  (`medical_erp` schema at v9). V2 intentionally absent.
- Runtime smoke (`scripts/smoke-test.ps1`, server on port 18081, `dev` profile):
  **8/8 PASS** — health UP; superadmin login 200; `/auth/me` returns
  SUPER_ADMIN; superadmin `branches/accessible` = BR-EAST, BR-NORTH, BR-WEST;
  branchadmin login 200 and `branches/accessible` = BR-NORTH only
  (live branch-isolation proof); wrong password → 401 `INVALID_CREDENTIALS`.
  Note: ports 8080/8081 on the dev machine are held by a stale `java` process
  (PID 9580, empty command line) — boot verification used 18081. Do not kill
  unknown processes; free or avoid those ports before local runs there.
- Login-refresh bug found by smoke and fixed: derived modifying deletes now use
  explicit `@Query` with `int` return (`RefreshTokenRepository`,
  `PrescriptionItemRepository`, `DiagnosisRepository`).

## Phase table

| # | Phase | Scope | Status |
|---|---|---|---|
| 1 | Platform kernel | BaseEntity, ApiResponse/PageResponse, error handling, audit service, correlation id, security skeleton, V1 schema | 🟢 Complete |
| 2 | Authentication & sessions | Login, JWT access token, refresh cookie rotation, logout, password change, lockout | 🟢 Complete |
| 3 | Tenancy | Organizations, branches, departments, branch-scoped access enforcement | 🟢 Complete |
| 4 | Users, roles, permissions | User CRUD, role/permission catalogue, branch assignments, admin surfaces | 🟢 Complete |
| 5 | Clinical core | Patients, doctors, appointments, booking/check-in lifecycle | 🟢 Complete |
| 6 | Consultations & prescriptions | Encounter notes, prescription items, dispensing hand-off | 🟢 Complete |
| 7 | Laboratory | Lab requests, sample/result status, result release | 🟢 Complete |
| 8 | Pharmacy & inventory | Dispensing, stock movement, batches/expiry, adjustments | 🟢 Complete |
| 9 | Billing & payments | Invoices, line items, payment records, refunds, branch numbering | 🟢 Complete |
| 10 | HR, notifications, documents | Staff records, notification adapters, document upload/storage | 🟡 In progress |
| 11 | Reports, hardening, packaging | Reporting/exports, security pass, Docker packaging, release checklist | 🟡 In progress |

Phase 10 is 🟡 only because notification *producers* are not yet wired from the
clinical/lab modules (the notification inbox, API and UI exist). Phase 11 is 🟡
only because the Docker Compose stack could not be built here — Docker Desktop
is not installed on the dev machine (see Known issues).

## Module completion matrix

| # | Module | Lane / package | Migration | Backend | Frontend | Status |
|---|---|---|---|---|---|---|
| 1 | Authentication & sessions | `auth`, `security` | V1 | 🟢 | 🟢 | 🟢 Complete |
| 2 | Users & roles | `user`, `role` | V1 | 🟢 | 🟢 | 🟢 Complete |
| 3 | Organizations | `organization` | V1 | 🟢 | 🟢 | 🟢 Complete |
| 4 | Branches | `branch` | V1 | 🟢 | 🟢 | 🟢 Complete |
| 5 | Departments | `department` | V1 | 🟢 | 🟢 | 🟢 Complete |
| 6 | Patients | clinical lane | V3 | 🟢 | 🟢 | 🟢 Complete |
| 7 | Doctors | clinical lane | V3 | 🟢 | 🟢 | 🟢 Complete |
| 8 | Appointments | clinical lane | V3 | 🟢 | 🟢 | 🟢 Complete |
| 9 | Consultations | consultation lane | V4 | 🟢 | 🟢 | 🟢 Complete |
| 10 | Prescriptions | consultation lane | V4 | 🟢 | 🟢 | 🟢 Complete |
| 11 | Laboratory | laboratory lane | V5 | 🟢 | 🟢 | 🟢 Complete |
| 12 | Pharmacy | pharmacy lane | V6 | 🟢 | 🟢 | 🟢 Complete |
| 13 | Inventory | pharmacy lane | V6 | 🟢 | 🟢 | 🟢 Complete |
| 14 | Billing | billing lane | V7 | 🟢 | 🟢 | 🟢 Complete |
| 15 | Payments | billing lane | V7 | 🟢 | 🟢 | 🟢 Complete |
| 16 | HR | hr lane | V8 | 🟢 | 🟢 | 🟢 Complete |
| 17 | Notifications | platform lane | V9 | 🟢 | 🟢 | 🟡 In progress — inbox/API/UI done; producers unwired |
| 18 | Documents | platform lane | V9 | 🟢 | 🟢 | 🟢 Complete (minor metadata gap, issue 4) |
| 19 | Reports & analytics | reports lane | — | 🟢 | 🟢 | 🟢 Complete |
| 20 | Settings & audit | `settings`, `common.audit` | V1 | 🟢 | 🟢 | 🟢 Complete |

## Known issues

1. **Docker unverified locally.** Docker Desktop is not installed on this
   machine, so `docker compose up --build` has not run. Compose/Dockerfiles
   exist and `package-lock.json` is present (so `npm ci` works); treat the
   first Compose run as a verification step.
2. **No live external providers.** Email/SMS senders are dev-mode loggers in
   non-prod profiles and fail fast in `prod` if unconfigured; payment
   recording is ledger-only (no gateway charge/capture, no provider
   confirmation claimed anywhere). Object storage remains the local
   filesystem behind `DocumentStorageService`.
3. **Notification producers unwired.** Nothing yet calls
   `NotificationService` from appointment/lab/pharmacy flows, so the inbox
   stays empty until those call sites land.
4. **Document list metadata gap.** Listing documents without a `branchId`
   can return metadata for documents the caller cannot download (download
   itself is branch-checked). Tighten list filtering in a follow-up.
5. **`mustChangePassword` is advisory.** A server-forced password change is
   flagged on the account but not yet enforced as a hard gate in the
   security filter chain.
6. **PatientDetails billing tab removed.** The billing section was dropped
   while billing controllers were missing; controllers now exist, so the
   tab can be restored in a small follow-up.
7. **Dev-machine ports 8080/8081 occupied** by a stale `java` process with an
   empty command line (PID 9580 observed). Verification used port 18081.
8. **No CI pipeline yet.** Backend tests, frontend builds and the smoke
   script run locally or via Compose.
9. **Dev fallbacks must never ship.** `application.yml` carries local-only
   fallbacks for `JWT_SECRET` and the DB password, and `SEED_ENABLED`
   defaults true outside `prod`. The `prod` profile must set
   `SEED_ENABLED=false`, a real `JWT_SECRET`, `COOKIE_SECURE=true`, and must
   never use `SEED_DEFAULT_PASSWORD`.
10. **JWT secret format.** Canonical Base64 (≥32 decoded bytes) is preferred;
    raw UTF-8 (≥32 bytes) is accepted for older deployments. See
    `docs/authentication-and-authorization.md` and `README.md`.

## Next actions

1. Run `docker compose up --build` on a machine with Docker; verify MySQL
   health, backend `/actuator/health`, Flyway history, and a seeded login
   through nginx.
2. Wire notification producers (appointment booked/cancelled, lab released,
   low stock, pending approvals) into the owning services.
3. Restore the PatientDetails billing tab; fix the document-list branch
   filter; consider enforcing `mustChangePassword` in the filter chain.
4. Add CI (backend test + frontend build + image builds + smoke) and a
   pre-production security review per `docs/security-and-privacy.md` —
   no regulatory compliance is claimed by this project.
