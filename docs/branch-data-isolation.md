# Branch data isolation

How the backend keeps one branch's operational and clinical records away from users assigned to
another branch, where that wall deliberately does not exist, and the test matrix that proves the
wall. Sources of record: `security/SecurityUtils.java`, `security/UserPrincipal.java`,
`security/AppUserDetailsService.java`, the Flyway migrations under
`backend/src/main/resources/db/migration/`, and the service layer of each module.

---

## 1. The model: two scoping columns, one principal

Every multi-tenant row carries its tenant coordinates in the database, never in a request:

| Column | Meaning | Set by |
|---|---|---|
| `organization_id` | Tenant boundary. A user belongs to exactly one organization (`users.organization_id`, `NOT NULL`). | Server, from the authenticated principal (`SecurityUtils.currentOrgId()`) on create |
| `branch_id` | Operating branch inside the organization. Nullable only on the tables listed in §7. | Server after validating the client-supplied value (§3), or from the existing row on update |

The principal's reachable set is rebuilt from the database on every request
(`AppUserDetailsService` → `UserPrincipal`):

```
branchIds = { b | (user, b) in user_branch_assignments AND active = 1 } ∪ { users.home_branch_id }
organizationId = users.organization_id        (home_branch_id may be null)
```

`home_branch_id` always implies access to that branch, even with no `user_branch_assignments`
row; removing an assignment row does not remove access while the home branch still points there.
A user with neither a home branch nor any active assignment can authenticate, but every
branch-scoped write fails (`requireDefaultBranch()` → `403 ACCESS_DENIED`,
"No branch assigned to your account") and branch-filtered lists simply return no rows.

Permissions are **user-global**, not per-branch: `user_branch_assignments.assignment_role` is
written (alphabetically first role code, `UserService`) and returned in DTOs, but no
authorization decision reads it. A receptionist assigned to BR-NORTH and BR-EAST has identical
permissions in both; assignment controls *where*, roles control *what*.

## 2. Scoped tables

`NOT NULL` business rows — both coordinates required by schema, both asserted in service code:

| Table | `organization_id` | `branch_id` | Notes |
|---|---|---|---|
| `branches` | NOT NULL | — (is the branch) | Tenant child; unique `(organization_id, code)` |
| `departments` | via branch | NOT NULL | Unique `(branch_id, code)`; a department is owned by exactly one branch |
| `patients`, `patient_identifiers` | NOT NULL | NOT NULL | Patient number unique per organization; identifier value unique per `(branch_id, type, value)` |
| `doctors`, `appointments` | NOT NULL | NOT NULL | |
| `consultations`, `diagnoses`, `prescriptions`, `prescription_items` | NOT NULL | NOT NULL | Coordinates denormalised onto child rows so predicates stay local |
| `lab_requests` | NOT NULL | NOT NULL | Request items reach the branch through the request row |
| `employees`, `attendance`, `leave_requests` | NOT NULL | NOT NULL | |
| `medicine_batches`, `dispensings`, `stock_movements`, `purchase_orders` | NOT NULL | NOT NULL | Pharmacy/inventory services exist; no HTTP controllers yet (see [api-documentation.md](api-documentation.md#7-modules-without-an-http-surface)) |
| `stock_transfers` | NOT NULL | `from_branch_id` + `to_branch_id`, both NOT NULL | The one intentional two-branch row; each leg is asserted separately in `StockTransferService` |
| `invoices`, `payments`, `refunds` | NOT NULL | NOT NULL | Billing services exist; no HTTP controllers yet |

Nullable coordinates — org-scoped but not branch-owned (full discussion in §7):
`lab_tests.branch_id`, `documents.branch_id`, `notifications.branch_id`,
`audit_logs.branch_id`, `system_settings.organization_id` (null = platform default).

## 3. The choke point, and client `branchId` validation

There is exactly one branch guard, and services call it rather than re-implementing it:

```java
// security/SecurityUtils.java
public static void assertBranchAccess(Long branchId) {
    UserPrincipal principal = currentPrincipal();
    if (!principal.canAccessBranch(branchId)) {
        throw ApiException.branchDenied();   // 403 BRANCH_ACCESS_DENIED
    }
}

// security/UserPrincipal.java
public boolean canAccessBranch(Long branchId) {
    if (branchId == null) return false;
    return roleCodes.contains("SUPER_ADMIN") || branchIds.contains(branchId);
}
```

Companion guard for the tenant boundary:

```java
public static void assertOrganizationAccess(Long organizationId) {
    if (principal.getRoleCodes().contains("SUPER_ADMIN")) return;
    if (!principal.getOrganizationId().equals(organizationId)) {
        throw ApiException(ORGANIZATION_ACCESS_DENIED, 403, …);
    }
}
```

Client-supplied `branchId` is an untrusted hint everywhere it appears — path variable
(`GET /branches/{branchId}/departments`), query parameter (`?branchId=` on lists and reports),
or request body (`PatientCreateRequest.branchId`, `CreateConsultationRequest.branchId`, …).
The rules, as implemented:

1. **Writes:** the supplied id is asserted *before* the row is touched, then the branch's own
   `organization_id` is asserted against the principal
   (`PatientService.create`: `assertBranchAccess(request.branchId())` →
   `assertOrganizationAccess(branch.organizationId)`). A branch id from another organization
   fails on the first check for any non-super-admin, because it cannot be in `branchIds`
   (assignments are only ever created inside the caller's scope,
   `UserService.resolveBranch`).
2. **Single-row reads/updates:** the row is loaded, then *its* stored coordinates are asserted —
   never a client parameter (`DoctorService.loadAccessible`,
   `AppointmentService` get/update, `PatientService` get/timeline). A foreign id therefore
   returns `403 BRANCH_ACCESS_DENIED`, not `404`: existence of the row is disclosed to an
   authenticated caller who already holds the relevant `*_READ` permission. This is consistent
   across services; clients must not treat 403-vs-404 as an opacity guarantee.
3. **Lists:** the predicate is built from the principal, not the parameter. Either the query is
   filtered `branch_id IN (principal.branchIds)` (patients, users, branches, HR), or an explicit
   `branchId` parameter is first asserted and then applied as an equality predicate
   (audit logs, lab requests, documents-when-parameter-present, prescriptions).
4. **Reports:** `ReportQueryService.resolveBranchScope(branchId)` asserts an explicit id;
   null resolves to the caller's default branch (`requireDefaultBranch()`), except super-admin
   null = organization-wide. Aggregate SQL always carries `organization_id` (directly, or via
   `branch_id IN (SELECT id FROM branches WHERE organization_id = :orgId)`), plus a
   `branch_id` predicate when a branch scope is resolved. `branch-comparison` additionally
   restricts its branch list to the principal's assignments for non-super-admins.
5. **Row moves are rejected:** update DTOs either omit `branchId` entirely (doctor update keeps
   no branch field; appointment update cannot change branch or patient) or re-assert it and
   forbid change (`PatientService.update` → `400 BUSINESS_RULE_VIOLATION` when the branch
   differs). There is no supported "move record to another branch" operation.

`assertBranchAccess(null)` is always false (`canAccessBranch` returns false for null), so
services only call it when an id is present, and treat a missing id as "use the row's branch"
(single-row ops) or "use the default branch" (`requireDefaultBranch()`: home branch, else first
assigned branch, else 403).

## 4. Where the guard is called (summary)

Representative call sites — every HTTP-facing service uses the same two methods; this list is
the audit trail, not an exhaustive grep:

| Surface | Guard pattern |
|---|---|
| Patients, doctors, appointments | create: assert body `branchId` + branch org; get/update/status: assert row org + row branch; list: `branchIds` predicate |
| Consultations, prescriptions | create/issue/cancel: assert consultation's stored org + branch; list/`pending-dispense`: assert explicit `branchId` (`pending-dispense` requires it) |
| Laboratory requests | create/list: assert explicit branch; lifecycle transitions (collect, assign, results, verify, release): assert row org + row branch via `loadRequest` |
| Laboratory catalog | §7 — org-wide by design |
| HR (employees, attendance, leaves) | assert employee's branch on write/read; `summary` falls back to `requireDefaultBranch()` |
| Users | list/get: org predicate + assignment visibility (`assertManageable`); assignment writes: every target branch resolved inside caller scope |
| Branches, departments | branch row asserted on get/update/status; department collection asserted on the path `branchId` |
| Audit logs | explicit `branchId` asserted; SQL additionally restricts to own org and (`branchIds` OR `branch_id IS NULL`) |
| Reports | `resolveBranchScope` (§3 rule 4) |
| Documents | §6 |

## 5. SUPER_ADMIN is a branch bypass, not a tenant bypass

`SUPER_ADMIN` short-circuits **both** guards: `canAccessBranch` returns true for any branch id,
and `assertOrganizationAccess` returns immediately for any organization id. That is the whole
exception — there is no separate super-admin data path. What it means in practice is
service-by-service, because most queries are scoped by construction to the principal's own
`organization_id` rather than by calling the guard:

| Mechanism | Super-admin behaviour |
|---|---|
| `assertBranchAccess` / `canAccessBranch` | Any branch id passes, assigned or not, in any organization |
| `assertOrganizationAccess` | Any organization id passes when a service consults it (e.g. branch create with explicit `organizationId`, single-row loads) |
| Org-scoped list SQL (`organization_id = principal.org`) | Still confined to the super-admin's **home organization** unless the service explicitly widens: `GET /organizations` (all orgs), `GET /audit-logs` (org predicate skipped), `GET /reports/organization` and branch-comparison aggregates |
| `GET /branches/accessible` | Branches of the principal's own organization only (active rows) — a super-admin's branch switcher is still single-tenant |
| Granting `SUPER_ADMIN` | Only an existing super-admin may assign the role (`UserService.resolveRoles`); platform-default settings likewise super-admin only |

Consequences to preserve in tests: a super-admin can open any single row by id across branches
(and across organizations where the service calls `assertOrganizationAccess`), but a super-admin
who lists branch-scoped endpoints without widening parameters sees the home organization's data.
Conversely, no non-super-admin path — extra roles, home-branch tricks, `assignment_role` edits —
ever widens branch reach: the set in §1 is the ceiling.

## 6. Documents and attachments

`documents` carries `organization_id NOT NULL` and `branch_id NULL` (V9). Behaviour is split:

- **Upload** (`POST /documents`): `organization_id` is always the principal's; a supplied
  `branchId` is asserted (§3). Omitting `branchId` stores a null-branch document.
- **Download / delete**: `assertDocumentAccess` asserts organization always, and branch whenever
  the document has one. Bytes of another branch's document are unreachable, and SHA-256 is
  re-verified before return.
- **List** (`GET /documents`): predicates are `organization_id = principal.org` +
  `deleted_at IS NULL`, plus equality filters for any parameter present. **Known gap:** with no
  `branchId` parameter, metadata (filename, category, entity link, size, uploader) for documents
  in *any* branch of the caller's organization is returned — branch restriction applies only
  when the caller names a branch. The bytes stay protected; the metadata does not. Treat this as
  a defect to fix in the service (add `branch_id IN (principal.branchIds) OR branch_id IS NULL`),
  not as a design decision, and cover it in the §8 matrix.

## 7. What is not isolated

Some tables are organization-scoped catalogs by design. Applying a branch wall to them would
break the workflow they exist for; the organization wall still applies to all of them.

| Table | Scoping | Why it is not branch-isolated |
|---|---|---|
| `lab_tests` | `organization_id` NOT NULL; `branch_id` **nullable**; unique `(organization_id, code)` | The test catalog is shared clinical reference data. A null `branch_id` is an organization-wide test; a non-null `branch_id` is a branch-local override. `LabTestCatalogService.list?branchId=X` returns rows where `branch_id IS NULL OR branch_id = X` (after asserting X), and `loadForWrite` asserts branch access only when the row has one. A test created at BR-NORTH can therefore be *ordered* from BR-EAST once it exists org-wide only if its `branch_id` is null — creating it with `branch_id` set makes it branch-local reference data, but requests reference tests by id within the same organization |
| `medicines`, `suppliers` | `organization_id` NOT NULL, no `branch_id` column at all | Catalog/reference rows. Stock itself lives on `medicine_batches` (`branch_id` NOT NULL), so isolation attaches to the quantity, not the product definition |
| `permissions`, `roles`, `role_permissions` | Global (no org, no branch) | The RBAC vocabulary is platform-wide; tenancy enters through assignments, not definitions |
| `organizations` | The tenant root itself | Cross-organization reach is a super-admin-only concern (§5) |
| `system_settings` | `(organization_id, setting_key)`; `organization_id` null = platform default inherited by every org | Settings are tenant configuration with a platform layer. Non-super-admins cannot write the platform layer; reads merge platform defaults under org overrides |
| `notifications` | `organization_id` NOT NULL, `branch_id` nullable, but inbox queries scope to the **recipient user** | Notifications are personal, not branch data: no endpoint accepts a recipient id, and `markRead` on another user's notification is `404`. Branch is provenance metadata only |
| `audit_logs` | `organization_id`/`branch_id` nullable | Org-level events (login, settings) legitimately have no branch. Query rule (§3): own org, and (`branch_id` in assignments **or null**) — so a branch-A user sees org-level rows including those caused by branch B. This is deliberate for operability and must be counted as cross-branch metadata visibility |

Departments are the counter-example that proves the rule: they look like reference data but are
branch-owned (`branch_id NOT NULL`, unique per branch), because staffing and reporting are
per-branch. Catalog-ness alone does not exempt a table; §7 rows are exempt because the *schema*
marks them nullable or omits the column, and the service logic above implements exactly that.

## 8. Test matrix — branch A vs B

Fixture: organization ORG with branches A and B; users **a-only** (B not assigned),
**b-only**, **a+b** (both assigned), **none** (no home branch, no assignments — still holds the
endpoint permission), **super** (`SUPER_ADMIN`, home org = ORG). Each cell states the expected
result for the a-only user unless noted. `403B` = `403 BRANCH_ACCESS_DENIED`,
`403` = `403 ACCESS_DENIED`, `403O` = `403 ORGANIZATION_ACCESS_DENIED`.

| # | Operation | a-only | a+b | none | super | Cross-org user (ORG2, a-branch id from ORG) |
|---|---|---|---|---|---|---|
| 1 | `GET /patients` (list) | Only A rows | A + B rows | Empty list | ORG rows (principal org scope) | Empty list (org predicate) |
| 2 | `GET /patients/{id}` id in B | `403B` | `200` | `403B` | `200` | `403B` (branch check precedes org in single-row loads) |
| 3 | `POST /patients` body `branchId=B` | `403B` | `201`/`200` per §5 note in api doc (200) | `403B` | `200` | `403B`; with own-org branch → `200` |
| 4 | `PUT /patients/{id}` (row in B), body `branchId=B` | `403B` | `200` | `403B` | `200` | `403B` |
| 5 | `PUT /patients/{id}` (row in A), body `branchId=B` | `403B` (assert before immutability-of-branch check) | `400 BUSINESS_RULE_VIOLATION` (branch move rejected) | `403B` | `400` (move rejected; bypass does not permit moves) | n/a |
| 6 | `GET /patients/lookup?query=` with `PATIENT_READ_ORG_WIDE` | A + B matches (permission is the wall, not assignment) | A + B | A + B if permission held | A + B (own org) | ORG2 matches only — org predicate still applies |
| 7 | `GET /patients/lookup` without `PATIENT_READ_ORG_WIDE` | `403` (insufficient permission; tested with a role lacking it) | `403` | `403` | `200` (super holds it via seed) | `403` |
| 8 | `POST /appointments` body `branchId=B`; `PATCH /appointments/{A-row}/status` | Create `403B`; patch own row `200` | Both `200` | Create `403B` | Both `200` | `403B` |
| 9 | `GET /consultations/{id}` (B row); `POST /consultations/{id}/finalize` (B row) | `403B` / `403B` | `200` / `200` | `403B` / `403B` | `200` / `200` | `403B` |
| 10 | `GET /prescriptions/pending-dispense?branchId=B` | `403B` | `200` list | `403B` | `200` | `403B` |
| 11 | `GET /lab/requests/{id}` (B row); `…/verify` (B row) with `LAB_VERIFY` | `403B` / `403B` | `200` / `200` | `403B` / `403B` | `200` / `200` | `403B` |
| 12 | `GET /lab/tests?branchId=B` | `403B` (parameter asserted) | `200`: org-wide (null) + B rows | `403B` | `200` (all org rows) | `403B` |
| 13 | `GET /lab/tests` (no branchId) | All org catalog rows incl. B-local tests (reference data, §7) | Same | Same | Same (own org) | ORG2 catalog only |
| 14 | `POST /lab/tests` body `branchId=B` | `403B` | `200` — creates B-local test | `403B` | `200` | `403B` |
| 15 | `GET /reports/branch?branchId=B`; `GET /reports/patients-monthly?branchId=B` | `403B` | `200` B-scope | `403B` (explicit id asserted before default resolution) | `200` | `403B` |
| 16 | `GET /reports/branch` (no branchId) | A-scope via default branch | Home-branch scope | `403` ("No branch assigned…" from `requireDefaultBranch`) | ORG-wide scope | ORG2 default-branch scope |
| 17 | `GET /documents` (no branchId) | **Known gap (§6): metadata incl. B documents** | All org metadata | All org metadata | All org metadata | Own-org metadata only |
| 18 | `GET /documents` `?branchId=B`; `GET /documents/{B-doc}/download`; `DELETE /documents/{B-doc}` | `403B` / `403B` / `403B` | `200` / bytes / soft-delete | `403B` / `403B` / `403B` | `200` / bytes / soft-delete | `403B` / `403O` / `403O` (download/delete assert organization before branch, §6) |
| 19 | `GET /audit-logs` | Own org rows with `branch_id ∈ {A}` **plus null-branch rows**; no B rows | Own org, A+B+null | Own org null-branch rows only | All orgs' rows (super widening, §5) | Own org only |
| 20 | `GET /audit-logs?branchId=B` | `403B` | `200` | `403B` | `200` | `403B` |
| 21 | `GET /hr/summary` (no branchId) | A-scope | Home-branch scope | `403` | ORG-wide | ORG2 default scope |
| 22 | `POST /hr/attendance` for B-branch employee | `403B` | `200` | `403B` | `200` | `403B` |
| 23 | `GET /branches/{B}`; `GET /branches/accessible` | `403B`; accessible = `[A]` | `200`; accessible = `[A,B]` | `403B`; accessible = `[]` | `200`; accessible = ORG branches | `403B`; accessible = own-org assignments |
| 24 | `PUT /users/{B-only-user}/branches` (caller a-only, target in B) | `403B`-class denial via `assertManageable`/branch resolution | `200` if caller scope covers all targets | `403` | `200` | `403O` |
| 25 | `GET /notifications`, `POST /notifications/{other-user-id}/read` | Own inbox only; foreign id `404` regardless of branch | Same | Same | Same (recipient scope is not bypassed) | Own inbox only |

Permission-denied cells (missing `*_READ`/`*_WRITE`) return `403 ACCESS_DENIED` from
`@PreAuthorize` before any branch logic runs; rows above assume the permission is held, so the
branch wall is the thing under test. Run this matrix per module in the service test-suite by
constructing principals with fixed `branchIds` sets — the guard reads only the principal, so no
HTTP layer is needed to prove rows 2–5, 8–14, 18, 22.
