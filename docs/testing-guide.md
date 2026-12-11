# Testing guide

How to run what exists today, what the test classpath can support, the
security assertions every lane must prove, and how to add a test class that
matches the codebase's conventions.

> **Current state (verified against the tree): the harness exists and exactly
> one test class does.** `backend/src/test/` contains `AuthServiceTest`
> (5 tests), a `TestDataFactory` support helper, and an H2
> `application-test.yml` test profile (§2). Everything else in §4 is still
> to be written. The frontend has no test runner and no `lint` script
> (`package.json` scripts are only `dev`, `build`, `preview`, `typecheck`).

---

## 1. Backend: Maven / Surefire

Test-scope dependencies already in `backend/pom.xml` (Spring Boot 3.5.6
parent): `spring-boot-starter-test` (JUnit 5, Mockito, AssertJ),
`spring-security-test` (MockMvc security post-processors), and
`com.h2database:h2`. Surefire is pinned with `-Xmx1024m`.

```bash
cd backend
mvn test                                   # run all tests (currently: AuthServiceTest, 5 tests)
mvn -Dtest=LabRequestServiceTest test      # one class
mvn -Dtest=LabRequestServiceTest#completeRejectsMissingResults test
mvn -DskipTests package                    # jar only — what the Docker build runs
```

No MySQL is needed for `mvn test` once tests exist, provided they use the
H2 setup in §2 (or mocks). `mvn -DskipTests compile` is the lane gate from
[`build-contract.md`](build-contract.md).

### Test classes present today

| Path | Class | Covers |
|---|---|---|
| `backend/src/test/java/com/medicalerp/auth/AuthServiceTest.java` | `AuthServiceTest` (5 tests, `@SpringBootTest` + `test` profile, deliberately `@Transactional` so the failed-login counter survives each throwing call inside one test) | `loginSuccessIssuesTokensAndResetsCounters` (access/refresh issued, refresh hash persisted, counters + `last_login_at` stamped); `wrongPasswordIncrementsFailedAttempts` (`401 INVALID_CREDENTIALS`, counter 1, no lock); `fiveWrongPasswordsLockTheAccount` (5th failure sets `locked_until`, correct password then refused `423 ACCOUNT_LOCKED` before any password check); `refreshRotatesTokenAndReuseRevokesAllTokens` (rotation lineage `replaced_by_hash`, reuse → `TOKEN_EXPIRED` and **all** user tokens revoked); `disabledAccountIsRejectedAfterCorrectPassword` (`403 ACCOUNT_DISABLED` only after password matches) |
| `backend/src/test/java/com/medicalerp/support/TestDataFactory.java` | `TestDataFactory` (support, not a test) | Builds org/branch/department/role/user (+permissions, super-admin), branch assignments, patient, doctor, lab test; `principalFor` / `authenticate` / `clearAuthentication` helpers for setting the security context. Test emails use `@mederp.test` |

That is the entire suite today. §4 is the required coverage list, written
as assertions to implement, in priority order; items already proven by
`AuthServiceTest` are marked ✔.

## 2. Test profile: H2 (`application-test.yml` — exists)

`backend/src/test/resources/application-test.yml` is in the tree and is
exactly the profile below: H2 in MySQL mode
(`jdbc:h2:mem:medicalerp_test;MODE=MySQL;…;DB_CLOSE_DELAY=-1`), Flyway
disabled (the migrations and the billing-sequence native upsert are
MySQL-only), Hibernate `create-drop` from entities, `sql.init.mode: never`,
dev seeding off (`app.seed.enabled: false`), a test-only JWT secret
(≥ 32 raw bytes), and document storage under `./target/test-storage`.
Two routes for new tests, with that same constraint between them:

- **Slice/unit tests (preferred, no DB):** `@WebMvcTest` for controllers
  with the service mocked, and plain Mockito unit tests for services. These
  need no datasource at all and are immune to the migration problem below.
- **Full-context tests (`@SpringBootTest`)** — the existing
  `AuthServiceTest` pattern: `@SpringBootTest` + `@ActiveProfiles("test")`
  against the shipped `application-test.yml` above (Flyway off, Hibernate
  builds the schema). Treat
  such tests as persistence/invariant tests, not migration tests — migration
  correctness is verified by booting against real MySQL (`docker compose up`)
  and checking `flyway_schema_history`.
- **Testcontainers is not a dependency** in the current pom. Adding it
  (MySQL 8.4 container) is the correct long-term route for migration tests;
  it is a deliberate pom change, not something to smuggle in per-lane.

Caveat for security tests: the JWT filter reloads the principal (roles,
permissions, branch assignments, enabled/locked) from the database on every
request. `@WithMockUser` / `SecurityMockMvcRequestPostProcessors.user(...)`
bypass that reload — fine for `@PreAuthorize` checks, but filter-level
assertions (disabled account, revoked role mid-token, lockout) need a real
user row, i.e. the H2 context route above.

## 3. Frontend gates

`frontend/package.json` defines exactly four scripts. The real gates are:

```bash
cd frontend
npm ci                  # clean install from package-lock.json (required by the Docker build)
npm run build           # tsc --noEmit && vite build  ← the production gate
npm run typecheck       # tsc --noEmit only
npm run dev             # Vite dev server (not a gate)
```

There is **no `lint` script and no test runner** (no Vitest/Jest, no ESLint
config in dependencies). Do not document `npm run lint` as passing — it
fails with "Missing script: lint" today. If linting/testing is wanted, it
is new tooling to add deliberately (config + lockfile), then wire it here.

---

## 4. Critical security assertions checklist

Each item is a test to write (MockMvc or service-level), grouped by the
control it proves. A lane is not done until its rows pass.

**Authentication**

- [ ] No token / garbage token / wrong-issuer / expired JWT → `401` on every
  business endpoint; tampered payload → `401`.
- [ ] Unknown email and wrong password return the identical
  `401 INVALID_CREDENTIALS` (no account enumeration).
- [ ] ✔ 5 failed logins → 6th (even with the correct password) → `423
  ACCOUNT_LOCKED` (`AuthServiceTest.fiveWrongPasswordsLockTheAccount`);
  after 15 min the counter is reset (5 fresh attempts) — expiry half still
  to write.
- [ ] ✔ Disabled account + correct password → `403 ACCOUNT_DISABLED`
  (`disabledAccountIsRejectedAfterCorrectPassword`); a still-valid access
  token stops working the next request after the account is disabled or
  locked (principal is rebuilt per request) — filter half still to write.
- [ ] ✔ Refresh: single-use rotation (old cookie → `401`); presenting a
  rotated/revoked token revokes **all** of the user's refresh tokens
  (`refreshRotatesTokenAndReuseRevokesAllTokens`);
  refresh cookie is `HttpOnly`, `Path=/api/v1/auth`, `SameSite=Lax`, and
  `Secure` when `COOKIE_SECURE=true`.
- [ ] Logout revokes only the presented refresh token; change-password
  revokes **all** refresh tokens, rejects the current password as the new
  one, and requires the current password.

**Authorization (RBAC)**

- [ ] Each controller endpoint denies (`403`) a principal lacking its
  `@PreAuthorize` permission — spot-check at minimum: `PATIENT_WRITE`,
  `APPOINTMENT_WRITE`, `CONSULTATION_WRITE`, `LAB_VERIFY`, `LAB_RELEASE`,
  `BILLING_REFUND`, `SALARY_READ` field filtering on employee reads,
  `ORG_WRITE`, `BRANCH_WRITE`, `USER_WRITE`, `ROLE_WRITE`.
- [ ] `LAB_TECHNICIAN` can enter results but **cannot** verify or release;
  verify only from `COMPLETED`, release only from `VERIFIED`; results are
  immutable (`409`) after `VERIFIED`.
- [ ] Assigning the `SUPER_ADMIN` role by a non-super-admin → `403`;
  non-super-admin reading/mutating a super-admin account → `403`;
  self-disable → `400`.

**Branch / organization isolation**

- [ ] Cross-branch read and write by id → `403 BRANCH_ACCESS_DENIED` for
  patients, appointments, consultations, lab requests, dispensings,
  invoices, transfers (each side checked: dispatch = source branch,
  approve/receive = destination branch).
- [ ] Cross-organization id → `403 ORGANIZATION_ACCESS_DENIED`.
- [ ] User with no home branch and no active assignment: branch writes →
  `403`, branch-filtered lists → empty (not an error).
- [ ] `SUPER_ADMIN`: branch check bypassed, organization check bypassed —
  assert both, plus that ordinary roles get neither.
- [ ] Client-supplied `branchId` is never trusted: request naming another
  branch than the row's branch → denied even with a valid token.

**Workflow invariants**

- [ ] Appointments: illegal transitions (`SCHEDULED → CHECKED_IN`,
  anything out of a terminal state) → `400`; overlapping blocking slot →
  `409 DOUBLE_BOOKING`; patient/doctor in another branch → `400`.
- [ ] Consultations: update after `FINALIZED` → `409 IMMUTABLE_RECORD`;
  amend creates a new row and leaves the original byte-identical.
- [ ] Patients: duplicate identifier at the same branch → `409`;
  branch move on update → `400`.
- [ ] Dispensing: expired batch (incl. expiry **today**) → `400`;
  insufficient stock → `409 INSUFFICIENT_STOCK`; cross-branch or
  wrong-medicine batch → `400`; second dispense for the same prescription
  → `409`; two concurrent dispenses of the last units → exactly one
  commits, on-hand never negative, ledger sums match.
- [ ] Transfers: approve from non-`REQUESTED` → `409`; dispatch before
  approval or receive before dispatch → `409`; FEFO auto-select picks the
  earliest-expiry batch; `TRANSFER_OUT` + `TRANSFER_IN` quantities cancel;
  insufficient single-batch stock → `409`.
- [ ] Billing: payment > balance → `400`; payment on cancelled invoice →
  `409`; discount without `BILLING_DISCOUNT` → `403`; discount/cancel after
  a payment exists → `409`; refund > amount paid → `400`; invoice returns
  to `REFUNDED` only when fully refunded. Concurrent payments on one
  invoice cannot overpay (invoice row lock).
- [ ] Audit: every mutation above writes exactly one `audit_logs` row with
  actor, action, entity and correlation id; failed validations write none.

## 5. How to add a test class

1. **Place it with its lane:** `backend/src/test/java/com/medicalerp/<lane>/…`
   mirroring `src/main/java`, named `*Test` (unit/slice) or `*IT` (full
   context). Surefire picks up `*Test` in `mvn test`.
2. **Unit test a service** (default choice): plain JUnit 5 + Mockito, no
   Spring context. Mock repositories/`SecurityUtils` collaborators as the
   service requires; assert thrown `ApiException` codes/statuses, not just
   messages. Example shape:

```java
package com.medicalerp.laboratory.service;

import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;

class LabRequestServiceTest {
    @Test
    void releaseOnlyFromVerified() {
        // arrange a LabRequest in COMPLETED with a LAB_RELEASE principal;
        // assert release() throws ApiException (400 invalid transition)
        // and that no repository save / audit call happened.
    }
}
```

   (Illustrative skeleton — fill in the service's real collaborators when
   writing the test. `SecurityUtils` reads the thread-local context, so
   service tests must set a `UserPrincipal` in `SecurityContextHolder` or
   be written as slice tests where MockMvc supplies it.)
3. **Controller test:** `@WebMvcTest(XController.class)` +
   `@MockitoBean` for the service (Boot 3.5 name; `@MockBean` is
   deprecated), `MockMvc` with `user(principal)` /
   `SecurityMockMvcRequestPostProcessors.jwt()`, assert status codes and
   the `{success,data,error,timestamp}` envelope.
4. **Context/integration test:** `@SpringBootTest` +
   `@ActiveProfiles("test")` with the §2 `application-test.yml`; build
   fixtures with the existing `TestDataFactory`
   (`com.medicalerp.support` — org/branch/department/role/user/patient/
   doctor/lab-test builders, `authenticate(user)` for the security
   context) instead of hand-rolling entities — never enable the dev seeder.
   Note `AuthServiceTest`'s deliberate class-level `@Transactional`: it
   keeps the service's failure-counter writes visible across throwing calls
   within one test; copy that only when the same visibility is what your
   test needs to observe.
5. **Run it alone, then the suite:** `mvn -Dtest=<Class> test`, then
   `mvn test`. Concurrent-lock tests (dispense/payment races) belong in the
   context tier against H2 with two transactions; keep them deterministic
   (latches/barriers), not sleeps.
6. **Frontend:** there is no runner to add a test to today (§3). Typecheck
   via `npm run build` is the only gate until tooling is deliberately added.
