# Documentation index

Every document in this repository, and what each one is for. Start at
[`README.md`](../README.md) for the system overview; use this index to find
the deep document for a given question.

## Root documents

| Document | Purpose |
|---|---|
| [`README.md`](../README.md) | System overview: features by module, stack, architecture diagram, quick start (Docker + manual), environment table, database/Flyway notes, known limitations. The intended-system description; it does not certify modules as done. |
| [`PROJECT_STATUS.md`](../PROJECT_STATUS.md) | Single source of truth for build progress: phase table (1–11), 20-module completion matrix, known issues, next actions. A row moves out of Pending only with recorded verification evidence. |
| [`DEV-CREDENTIALS.local.md`](../DEV-CREDENTIALS.local.md) | **Dev-only** seeded accounts (14 `@mederp.dev` users, shared `SEED_DEFAULT_PASSWORD`). Git-ignored, local file, never production. Pointer only — the accounts are created by `CoreDevSeeder` under the `dev` profile. |

## `docs/` — technical documents

| Document | Purpose |
|---|---|
| [`build-contract.md`](build-contract.md) | The compile contract for every module lane: kernel classes that must not be modified, hard rules (branch scoping, DTOs, transactions, money/timestamps, audit), lane migration numbers (V3–V9) and seed order, frontend contract. Read first before writing lane code. |
| [`database-erd.md`](database-erd.md) | Full schema: Mermaid ERD for all 41 tables + the `v_inventory_stock` view, tenant-key scope table, specification-to-implementation mapping (`lab_results`, `inventory`), status-column/value table, branch-isolation model, indexing conventions. |
| [`system-architecture.md`](system-architecture.md) | System architecture: runtime topology, module/layer structure, request flow through filters and services, tenancy enforcement points. |
| [`api-documentation.md`](api-documentation.md) | HTTP surface per module: endpoints, request/response DTOs, status codes, and the modules that (as of writing) have services but no controllers (pharmacy, inventory, billing). |
| [`authentication-and-authorization.md`](authentication-and-authorization.md) | Auth model in depth: JWT access token (claims, per-request DB reload), rotating refresh-token cookie (reuse detection), login/lockout order, password rules, the 12 roles and 46-permission catalogue, branch-assignment model, known weaknesses. |
| [`business-workflows.md`](business-workflows.md) | The five end-to-end business flows as numbered steps with exact tables and status transitions: (a) patient visit register→payment, (b) laboratory request→release, (c) pharmacy dispensing rules, (d) inventory transfer request→receive with pessimistic locking, (e) branch/user onboarding by `SUPER_ADMIN`. |
| [`deployment-guide.md`](deployment-guide.md) | How to run it: Docker Compose local stack (env vars, ports 3307/8080/5173, healthchecks, Flyway on boot, `mysql_data`/`backend_storage` volumes), no-Docker dev (local MySQL 8, `mvn spring-boot:run`, `npm run dev`), and the production checklist (JWT secret strength, `COOKIE_SECURE=true`, CORS, seed/docs off, backups, TLS, non-root). |
| [`branch-data-isolation.md`](branch-data-isolation.md) | Branch isolation in depth: the two scoping columns and one-principal model, where the wall deliberately does not exist (catalog tables, platform tables, super admin), and the test matrix that proves it. |
| [`testing-guide.md`](testing-guide.md) | How to test: `mvn test` and Surefire setup, the H2 `test` profile and the one existing test class (`AuthServiceTest`), frontend `npm run build`/`typecheck` gates (no lint/test runner today), the critical security-assertions checklist, and how to add a test class per lane. |
| [`security-and-privacy.md`](security-and-privacy.md) | Security posture in one place: shipped controls vs. obligations before real patient data, threat model, and the pre-production requirements (detail in the auth and branch-isolation documents above). |
| [`README-INDEX.md`](README-INDEX.md) | This index. |

## Referenced but not present

None. Every document linked from another document in this tree exists
(including `security-and-privacy.md` and `branch-data-isolation.md`, linked
from [`authentication-and-authorization.md`](authentication-and-authorization.md)
and [`database-erd.md`](database-erd.md)).

## Where things live in code (quick map)

| Concern | Path |
|---|---|
| Backend app, config | `backend/src/main/java/com/medicalerp/`, `backend/src/main/resources/application*.yml` |
| Migrations | `backend/src/main/resources/db/migration/` (`V1` core, `V3`–`V9` lanes) |
| Dev seeders | `backend/src/main/java/com/medicalerp/common/seed/` + per-lane `common/seed/` |
| Frontend | `frontend/src/`, `frontend/package.json`, `frontend/nginx.conf` |
| Packaging | `backend/Dockerfile`, `frontend/Dockerfile`, `docker-compose.yml`, `.env.example` |
