# Medical ERP — Centralized Multi-Branch Portal

A multi-tenant medical ERP for clinic groups: one organization, many branches, one
shared patient and clinical record. The backend is a Spring Boot 3.5 / Java 17 API
with MySQL + Flyway; the frontend is a Vite SPA served by nginx. Everything runs
locally with one `docker compose up`.

> Implementation state is tracked in [`PROJECT_STATUS.md`](PROJECT_STATUS.md). This
> README describes the intended system; it does not certify any module as done.

## Features by module

**Identity and access**

| Module | Scope |
|---|---|
| Authentication | Email/password login, short-lived JWT access token (15 min), rotating refresh token in an httpOnly cookie, logout, password change |
| Users & Roles | User accounts, role assignment, permission catalogue, per-branch assignment, account lockout after repeated failures |
| Organizations | Tenant record, currency/timezone settings, organization-level administration |
| Branches | Branch registry per organization, branch-scoped access enforcement |
| Departments | Departments under a branch (clinical and administrative) |
| Settings & Audit | System settings, audit trail for every mutating endpoint, correlation id on every request |

**Clinical operations**

| Module | Scope |
|---|---|
| Patients | Patient registry with branch scoping, demographics, medical record number, search |
| Doctors | Doctor profiles, specialties, department and branch affiliation, availability |
| Appointments | Booking, check-in, rescheduling, cancellation, status flow per branch |
| Consultations | Encounter notes tied to patient, doctor, appointment and branch |
| Prescriptions | Prescription items linked to a consultation, dispensing hand-off to pharmacy |
| Laboratory | Lab requests, sample status, result entry and release |
| Pharmacy | Dispensing against prescriptions, batch/expiry aware stock movement |
| Inventory | Stock levels per branch, receipts, issues, adjustments, low-stock visibility |
| Billing | Invoices, line items, totals, status lifecycle, branch-scoped numbering |
| Payments | Payment records against invoices, method, reference, refund trail |

**Operations and reporting**

| Module | Scope |
|---|---|
| HR | Staff records, department assignment, attendance/leave data |
| Notifications | In-app notifications; email/SMS adapters in dev mode |
| Documents | Patient/clinical document upload, metadata, local disk storage |
| Reports & Analytics | Branch and organization reporting, revenue/volume summaries, exports |

## Stack

| Layer | Technology |
|---|---|
| Backend | Java 17, Spring Boot 3.5.6, Spring Web, Spring Data JPA, Spring Security, Bean Validation, AOP, Actuator |
| Auth | JJWT 0.12.6 (HS256), BCrypt password hashing, DB-backed refresh tokens |
| Persistence | MySQL 8.4 (utf8mb4), Hibernate in `validate` mode, Flyway migrations |
| API docs | springdoc-openapi 2.8.9 (Swagger UI + OpenAPI JSON) |
| Frontend | Vite SPA, static build served by nginx |
| Packaging | Maven 3.9, Node 22 Alpine, Docker multi-stage, Docker Compose |
| Tests | JUnit 5 / Spring Boot Test / Spring Security Test; H2 available on the test classpath |

## Architecture

```
Browser
   │  http://localhost:5173
   ▼
nginx  (frontend container, :80)
   ├── /            → /usr/share/nginx/html (Vite dist, SPA fallback)
   ├── /assets/*    → hashed static assets, 7-day cache
   ├── /healthz     → container health
   └── /api/*       → proxy to backend:8080
                        │
                        ▼
                 Spring Boot API (:8080)
                   ├── CorrelationIdFilter → JWT filter → controller
                   ├── service layer: branch access re-checked server-side
                   ├── Flyway migrate + Hibernate schema validate at boot
                   ├── /actuator/health (liveness/readiness probes)
                   └── documents under /app/storage/documents
                        │ JDBC
                        ▼
                 MySQL 8.4 (:3306, host :3307)
                   └── volume mysql_data
```

Key properties:

- **Multi-tenancy is server-enforced.** Every branch-scoped record carries
  `organization_id` and `branch_id`; services call `SecurityUtils.assertBranchAccess`
  before reading or writing. Client-supplied branch ids are validated, never trusted.
  `SUPER_ADMIN` passes through `canAccessBranch`.
- **Response envelope is uniform.** Controllers return
  `ApiResponse<...>` → `{ success, data, error, timestamp }`; lists return
  `PageResponse` inside it.
- **Schema truth lives in Flyway.** `ddl-auto: validate` means the app refuses to
  start if the database does not match the entities. Migrations are the only way
  the schema changes.
- **Documents are files, not blobs.** Metadata in MySQL, bytes on disk under the
  mounted storage volume.

## Prerequisites

| Requirement | Version | Needed for |
|---|---|---|
| Java | 17+ | backend |
| Maven | 3.9+ | backend build (or use the Docker build) |
| Node.js | 20+ (Docker uses 22) | frontend dev/build |
| Docker + Compose | Docker 24+, Compose v2 | one-command stack, MySQL |
| MySQL | 8.0+ | only if you do not use the Docker MySQL |

## Quick start with Docker

```bash
cp .env.example .env      # PowerShell: Copy-Item .env.example .env
```

Fill the blank secrets in `.env`:

```bash
openssl rand -base64 24   # MYSQL_ROOT_PASSWORD
openssl rand -base64 24   # MYSQL_PASSWORD — also set the same value in DB_PASSWORD
openssl rand -base64 48   # JWT_SECRET (raw-UTF-8 key, >= 32 chars)
```

Then:

```bash
docker compose up --build
```

| Service | URL / port |
|---|---|
| Frontend | http://localhost:5173 |
| Backend API | http://localhost:8080 |
| Swagger UI | http://localhost:8080/swagger-ui.html |
| Health | http://localhost:8080/actuator/health |
| MySQL | `localhost:3307` (container `mysql:3306`) |

The backend container waits for MySQL's healthcheck, then runs Flyway and the dev
seed on first boot (`SPRING_PROFILES_ACTIVE=dev`, `SEED_ENABLED=true`).

```bash
docker compose logs -f backend   # follow startup / migration output
docker compose down              # stop, keep data
docker compose down -v           # stop and delete mysql_data + backend_storage
```

## Manual development startup

**1. MySQL** (skip if you already run MySQL 8 on 3306):

```bash
docker compose up -d mysql
```

This creates the `medical_erp` database and application user from `.env`, exposed on
host port **3307**. Connect the host-run backend to it:

```powershell
cd backend
$env:DB_URL        = "jdbc:mysql://localhost:3307/medical_erp?useSSL=false&allowPublicKeyRetrieval=true&serverTimezone=UTC&characterEncoding=utf8"
$env:DB_USERNAME   = "medical_erp"
$env:DB_PASSWORD   = "<MYSQL_PASSWORD from .env>"
$env:JWT_SECRET    = "<JWT_SECRET from .env>"
mvn spring-boot:run
```

The default profile is `dev`, so Flyway migrates and the dev seeder runs. If you use
a local MySQL on 3306, use port 3306 in the URL and create the schema/user first
(see [Database setup](#database-setup--flyway)).

**2. Frontend**

```bash
cd frontend
npm install
# frontend/.env.local
# VITE_API_BASE_URL=http://localhost:8080
npm run dev
```

Vite serves on http://localhost:5173, which is the CORS default in
`application.yml`.

## Environment configuration

All values are read by Spring through `application.yml` placeholders or by Compose
from `.env`. Compose uses `${VAR:-default}` only for non-sensitive values; the
database passwords and `JWT_SECRET` have no fallback and stop the stack with a
message when missing.

| Variable | Default | Purpose |
|---|---|---|
| `MYSQL_ROOT_PASSWORD` | — (required) | MySQL root password inside the container |
| `MYSQL_DATABASE` | `medical_erp` | Schema created on first MySQL boot |
| `MYSQL_USER` | `medical_erp` | Application DB account |
| `MYSQL_PASSWORD` | — (required) | Password for `MYSQL_USER` |
| `DB_URL` | `jdbc:mysql://mysql:3306/medical_erp?...` | JDBC URL; use `localhost:3307` when the backend runs on the host |
| `DB_USERNAME` | `medical_erp` | Must match `MYSQL_USER` |
| `DB_PASSWORD` | — (required) | Must match `MYSQL_PASSWORD` |
| `JWT_SECRET` | — (required) | HS256 key; raw UTF-8 bytes, 32+ chars. `openssl rand -base64 48` |
| `CORS_ALLOWED_ORIGINS` | `http://localhost:5173` | Comma-separated allowed browser origins |
| `SEED_ENABLED` | `true` | Run the dev seeders (`@Profile("dev")`) at startup |
| `SEED_DEFAULT_PASSWORD` | `DevPassw0rd!` | Password for seeded demo accounts; dev only |
| `COOKIE_SECURE` | `false` | `Secure` flag on the refresh cookie; `true` behind HTTPS |
| `SERVER_PORT` | `8080` | Backend listen port (and host port in Compose) |
| `VITE_API_BASE_URL` | empty | Build-time SPA API origin. Empty = same-origin `/api` via nginx |
| `DOCUMENT_STORAGE_ROOT` | `./storage/documents` | Document bytes on disk; Compose fixes it to `/app/storage/documents` |

`JWT_SECRET` note: `JwtService` calls `secret.getBytes(UTF_8)` directly — it does not
base64-decode the value. Use the generated base64 **text** as the secret; its ASCII
length (64 chars for 48 random bytes) is the HS256 key length.

## Database setup & Flyway

- `spring.flyway.enabled=true`, locations `classpath:db/migration` (dev adds
  `classpath:db/dev`), `baseline-on-migrate=false`, `validate-on-migrate=true`.
- `spring.jpa.hibernate.ddl-auto=validate`. Hibernate never creates or alters
  tables; a schema drift fails startup instead of being silently "fixed".
- `V1__core_schema.sql` holds the kernel: organizations, branches, departments,
  users, roles, permissions, branch assignments, refresh tokens, audit log,
  system settings.
- Lane migrations are assigned in [`docs/build-contract.md`](docs/build-contract.md):
  `V3` clinical core, `V4` consultation, `V5` laboratory, `V6` pharmacy/inventory,
  `V7` billing, `V8` HR, `V9` platform. Never edit a migration that has already run —
  Flyway validates checksums and will refuse to start.
- To reset a dev database completely: `docker compose down -v` (drops both volumes),
  then `docker compose up --build`.

Manual MySQL without Docker:

```sql
CREATE DATABASE medical_erp CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE USER 'medical_erp'@'%' IDENTIFIED BY '<password>';
GRANT ALL PRIVILEGES ON medical_erp.* TO 'medical_erp'@'%';
FLUSH PRIVILEGES;
```

The dev seed creates organization `MHG`, branches `BR-NORTH`, `BR-EAST`, `BR-WEST`,
the role/permission catalogue, departments and demo users (including
`superadmin@mederp.dev` and `orgadmin@mederp.dev`, all using
`SEED_DEFAULT_PASSWORD`). It is idempotent and only runs under the `dev` profile.

**Demo credentials:** see `DEV-CREDENTIALS.local.md` in the repository root. That
file is git-ignored and is not part of the published tree.

## API documentation

- Swagger UI: `http://localhost:8080/swagger-ui.html`
- OpenAPI JSON: `http://localhost:8080/api-docs`
- All business endpoints live under `/api/v1/<module>` and expect
  `Authorization: Bearer <accessToken>` plus `Content-Type: application/json`.
- The `prod` profile disables both endpoints unless `API_DOCS_ENABLED=true`.
- Error shape: `{ "success": false, "error": { "code", "message", "fieldErrors" } }`;
  the SPA surfaces `error.message` and maps `fieldErrors` onto forms.

## Tests and build verification

```bash
# Backend tests (no MySQL required; H2 is on the test classpath)
cd backend && mvn test

# Backend package without tests (what the Docker build runs)
cd backend && mvn -DskipTests package

# Frontend dependency install + production build
cd frontend && npm ci && npm run build
```

The backend test scope includes `spring-boot-starter-test`, `spring-security-test`
and H2, so tests run without MySQL. The frontend package defines its own scripts;
`npm run build` is the required gate before a Docker image is built.

## Project structure

```
arun/
├── backend/
│   ├── Dockerfile                 # multi-stage Maven build → Temurin JRE, non-root
│   ├── .dockerignore
│   ├── pom.xml
│   └── src/main/
│       ├── java/com/medicalerp/
│       │   ├── MedicalErpApplication.java
│       │   ├── auth/              # login, refresh, logout, password change
│       │   ├── branch/
│       │   ├── common/            # BaseEntity, ApiResponse, PageResponse, audit, errors, seeding
│       │   ├── config/            # Spring Security wiring
│       │   ├── department/
│       │   ├── organization/
│       │   ├── role/              # RoleCodes, Permissions
│       │   ├── security/          # JWT filter/service, UserPrincipal, SecurityUtils
│       │   ├── settings/
│       │   └── user/
│       └── resources/
│           ├── application.yml
│           ├── application-dev.yml
│           ├── application-prod.yml
│           └── db/migration/      # Flyway V1..V9 (V1 present, lanes add V3..V9)
├── frontend/
│   ├── Dockerfile                 # node:22-alpine build → nginx:alpine
│   ├── nginx.conf                 # SPA fallback, gzip, security headers, /api proxy
│   ├── .dockerignore
│   ├── src/
│   └── package.json
├── docs/
│   └── build-contract.md          # lane interface contract (kernel + rules)
├── docker-compose.yml             # mysql + backend + frontend
├── .env.example
├── .gitignore
├── README.md
└── PROJECT_STATUS.md
```

## Known limitations

- **No live payment gateway.** Payments are recorded in the ERP; no processor,
  terminal or acquirer integration exists. Card data is never stored.
- **Email/SMS run in dev mode.** Notification adapters log instead of delivering
  until a provider is configured and credentials are supplied.
- **Local file storage only.** Documents are written to
  `DOCUMENT_STORAGE_ROOT` (`./storage/documents`, volume `backend_storage` in
  Compose). No S3/object storage, no shared storage across replicas.
- **Dev stack is plain HTTP.** `COOKIE_SECURE=false` and no TLS termination; put a
  TLS proxy in front before exposing anything beyond localhost.
- **No CI pipeline yet.** Builds and tests are run locally / by Docker Compose.
- **No insurance/claims clearinghouse integration** in the current scope.

## Status and roadmap

The authoritative, continuously updated status lives in
[`PROJECT_STATUS.md`](PROJECT_STATUS.md): the phase table (1–11), the 20-module
completion matrix, known issues and next actions. Build agents update that file as
lanes land; this README deliberately does not duplicate a status that would go stale.
