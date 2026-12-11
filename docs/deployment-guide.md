# Deployment guide

Three ways to run Medical ERP: the full Docker stack (one command), a
no-Docker local dev setup (MySQL + Maven + Vite on the host), and the
production checklist. Versions and defaults below are taken from
`docker-compose.yml`, `.env.example`, `backend/src/main/resources/application*.yml`,
and the two Dockerfiles — where they disagree with older README text, the
files win and the difference is called out.

---

## 1. Local stack with Docker Compose (recommended)

Stack: `mysql:8.4` → backend (Spring Boot 3.5.6, Java 17, multi-stage
Maven build, Temurin JRE runtime) → frontend (Node 22 build → `nginx:alpine`
serving the Vite SPA and proxying `/api/` to `backend:8080`).
Compose project name: `medical-erp`.

### 1.1 Configure secrets first

```bash
cp .env.example .env        # PowerShell: Copy-Item .env.example .env
openssl rand -base64 24     # MYSQL_ROOT_PASSWORD
openssl rand -base64 24     # MYSQL_PASSWORD — set the same value in DB_PASSWORD
openssl rand -base64 48     # JWT_SECRET (use the base64 TEXT; see §1.3)
```

Compose **hard-fails** with a "copy .env.example to .env" message if
`MYSQL_ROOT_PASSWORD`, `MYSQL_PASSWORD`, `DB_PASSWORD`, `JWT_SECRET` or
`SEED_DEFAULT_PASSWORD` is unset — those five have no inline default.
`.env` is git-ignored; never commit it.

### 1.2 Environment variables (Compose view)

| Variable | Default in Compose | Required | Purpose |
|---|---|---|---|
| `MYSQL_ROOT_PASSWORD` | — | yes | MySQL root password (container only) |
| `MYSQL_DATABASE` | `medical_erp` | no | Schema created on first MySQL boot |
| `MYSQL_USER` | `medical_erp` | no | Application DB account |
| `MYSQL_PASSWORD` | — | yes | Password for `MYSQL_USER`; must equal `DB_PASSWORD` |
| `DB_URL` | `jdbc:mysql://mysql:3306/medical_erp?useSSL=false&allowPublicKeyRetrieval=true&serverTimezone=UTC&characterEncoding=utf8` | no | JDBC URL; internal DNS name `mysql` |
| `DB_USERNAME` | `medical_erp` | no | Must match `MYSQL_USER` |
| `DB_PASSWORD` | — | yes | Must match `MYSQL_PASSWORD` |
| `JWT_SECRET` | — | yes | HS256 key, raw UTF-8 bytes of the string, ≥ 32 chars |
| `CORS_ALLOWED_ORIGINS` | `http://localhost:5173` | no | Comma-separated browser origins, no trailing slash |
| `COOKIE_SECURE` | `false` | no | `Secure` flag on refresh cookie; `true` behind HTTPS |
| `SERVER_PORT` | `8080` | no | Backend port inside container **and** published host port |
| `SEED_ENABLED` | `true` | no | Master switch read by the dev seed runner |
| `SEED_DEFAULT_PASSWORD` | — (in `.env.example`: `DevPassw0rd!`) | yes (Compose) | Password for seeded demo accounts; dev only |
| `VITE_API_BASE_URL` | empty | no | Build-time SPA API origin; empty = same-origin `/api` via nginx |
| `SPRING_PROFILES_ACTIVE` | `dev` (hard-coded in Compose) | — | Compose always boots the dev profile; see §3 |
| `DOCUMENT_STORAGE_ROOT` | `/app/storage/documents` (hard-coded) | — | Document bytes in the backend container |

### 1.3 Ports, healthchecks, boot order, volumes

| Service | Host port | Container port | Notes |
|---|---|---|---|
| `mysql` | **3307** | 3306 | Host 3307 keeps the stack clear of a host MySQL on 3306 |
| `backend` | **8080** (`SERVER_PORT`) | 8080 | API + `/actuator/health` + (dev) Swagger UI |
| `frontend` | **5173** | 80 (nginx) | SPA shell; `/api/` proxied to `backend:8080`; `/healthz` for its probe |

Boot order is health-gated: `backend.depends_on.mysql` requires
`service_healthy`; `frontend.depends_on.backend` likewise.

| Service | Compose healthcheck | Dockerfile `HEALTHCHECK` |
|---|---|---|
| `mysql` | `mysqladmin ping` — interval 10s, timeout 5s, 10 retries, start-period 30s | — |
| `backend` | `curl /actuator/health` — 15s / 5s / 10 retries / **120s start-period** (covers Flyway + Hibernate `ddl-auto: validate` on first boot) | 30s / 5s / 90s start / 5 retries, same URL |
| `frontend` | none in Compose (depends on backend health) | `wget --spider /healthz` — 30s / 3s / 10s start / 3 retries |

**Flyway runs on every backend boot** (`spring.flyway.enabled=true`,
`validate-on-migrate=true`, `baseline-on-migrate=false`), locations
`classpath:db/migration`, plus `classpath:db/dev` under the `dev` profile.
Hibernate is `validate` only — the app refuses to start on schema drift, so
a failed migration means a down backend, loudly, in `docker compose logs`.
The dev seed (`SPRING_PROFILES_ACTIVE=dev` + `SEED_ENABLED=true`) then runs
idempotently; see `DEV-CREDENTIALS.local.md` (repo root).

Named volumes:

| Volume | Mount | Contents | `down -v` consequence |
|---|---|---|---|
| `mysql_data` | `/var/lib/mysql` | All MySQL data (Flyway history included) | **Database destroyed** |
| `backend_storage` | `/app/storage` | `documents/` — uploaded document bytes | All uploaded files destroyed |

```bash
docker compose up --build     # build + start (first boot migrates + seeds)
docker compose ps             # health status per service
docker compose logs -f backend
docker compose down           # stop, keep volumes
docker compose down -v        # stop and DELETE mysql_data + backend_storage
curl http://localhost:8080/actuator/health
curl -o /dev/null -w "%{http_code}\n" http://localhost:5173/
```

URLs: frontend `http://localhost:5173`, API `http://localhost:8080/api/v1/…`,
Swagger UI `http://localhost:8080/swagger-ui.html` (dev profile only),
health `http://localhost:8080/actuator/health`.

---

## 2. No-Docker local development

Prerequisites: Java 17+, Maven 3.9+, Node 20+ (the Docker frontend build
uses Node 22), and MySQL 8 — either your own server or just the Compose
MySQL container.

### 2.1 MySQL (choose one)

Option A — Docker MySQL only (host port 3307):

```bash
docker compose up -d mysql
```

Option B — a local MySQL 8 server: create the schema and app user once:

```sql
CREATE DATABASE medical_erp CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE USER 'medical_erp'@'%' IDENTIFIED BY '<password>';
GRANT ALL PRIVILEGES ON medical_erp.* TO 'medical_erp'@'%';
FLUSH PRIVILEGES;
```

### 2.2 Backend on the host

Default profile is `dev` (`spring.profiles.default: dev`), so Flyway
migrates and the dev seeder runs. Point the datasource at whichever MySQL
you chose (3307 for Option A, 3306 for Option B):

```powershell
cd backend
$env:DB_URL       = "jdbc:mysql://localhost:3307/medical_erp?useSSL=false&allowPublicKeyRetrieval=true&serverTimezone=UTC&characterEncoding=utf8"
$env:DB_USERNAME  = "medical_erp"
$env:DB_PASSWORD  = "<MYSQL_PASSWORD from .env>"
$env:JWT_SECRET   = "<JWT_SECRET from .env>"
mvn spring-boot:run
```

Unset variables fall back to local-only defaults in `application.yml`
(`DB_PASSWORD=medical_erp_dev_only`, a published dev `JWT_SECRET`) — fine
on a laptop, never acceptable anywhere shared.

### 2.3 Frontend on the host

```bash
cd frontend
npm install
# frontend/.env.local  (either works — see note)
#   VITE_API_BASE_URL=http://localhost:8080    # direct calls to the host backend
#   (or leave unset/empty and rely on the Vite /api proxy to localhost:8080)
npm run dev            # Vite on http://localhost:5173
```

`vite.config.ts` proxies `/api` → `http://localhost:8080`, so the empty-base
mode works without nginx. `CORS_ALLOWED_ORIGINS` already defaults to
`http://localhost:5173`, matching the dev server origin.

---

## 3. Production checklist

The shipped Compose file is a **development** stack: it hard-codes
`SPRING_PROFILES_ACTIVE=dev`. Production means overriding that (a Compose
override file or a real orchestrator manifest), setting the variables
below, and putting TLS in front of a plain-HTTP app. Do not expose the dev
Compose as-is.

**Secrets and identity**

- [ ] `JWT_SECRET` set to a fresh ≥ 32-char high-entropy value
  (`openssl rand -base64 48` → use the full 64-char text). `JwtService`
  reads the raw UTF-8 bytes and does **not** base64-decode (the
  `application.yml` comment claiming otherwise is wrong) — never reuse the
  `application.yml` dev fallback, and rotate it to invalidate all access
  tokens (15-min TTL bounds the exposure window either way).
- [ ] `MYSQL_ROOT_PASSWORD`, `MYSQL_PASSWORD`/`DB_PASSWORD` are distinct,
  generated values (`openssl rand -base64 24`); the app connects as
  `MYSQL_USER`, never root.
- [ ] `SEED_ENABLED=false` and `SPRING_PROFILES_ACTIVE=prod`; **never** set
  `SEED_DEFAULT_PASSWORD` in production (Compose requires the variable to
  exist — supply a throwaway value only if you must boot via this Compose
  file, with seeding off and no seed running). Roles/permissions are seeded
  only under `dev` today: a production bootstrap for the RBAC catalog does
  not exist in code — provision roles/permissions and the first
  `SUPER_ADMIN` deliberately (see
  [`business-workflows.md`](business-workflows.md) (e)), then verify a login.
- [ ] All seeded demo accounts (`*@mederp.dev`) absent from production DBs;
  `DEV-CREDENTIALS.local.md` is dev-only and git-ignored.

**Cookies, CORS, docs**

- [ ] `COOKIE_SECURE=true` (the `prod` profile already forces
  `app.security.jwt.cookie-secure: true`; keep the env var consistent) and
  the `/api` path is served over **HTTPS** — the stack itself is plain HTTP
  (frontend nginx listens on :80, no TLS in any image). Terminate TLS at a
  reverse proxy/load balancer in front and forward `X-Forwarded-Proto`
  (Spring is already on `forward-headers-strategy: framework`).
- [ ] `CORS_ALLOWED_ORIGINS` lists exactly your production origin(s), no
  trailing slash, no `*`.
- [ ] Swagger/OpenAPI disabled: the `prod` profile defaults
  `API_DOCS_ENABLED=false` (both `/api-docs` and `/swagger-ui.html` off).
  Leave it unset/false; only enable behind auth for a break-glass debug
  window.
- [ ] Refresh cookie `SameSite` stays `Lax` (or `Strict`); never `None`
  without CSRF tokens.

**Runtime hardening**

- [ ] Non-root containers: the backend image already runs as `app`
  (uid 1001, `USER app`); keep `backend_storage` writable only by that uid.
  The frontend image is stock `nginx:alpine` (master process as root) —
  accept it only behind your TLS proxy, or rebuild on the unprivileged
  nginx image with port 8080 + read-only rootfs.
- [ ] Only `health` + `info` actuator endpoints are exposed
  (`management.endpoints.web.exposure.include`) — keep it that way; block
  `/actuator/**` except the health probe at the proxy if possible.
- [ ] MySQL port **not** published publicly (in Compose it binds host 3307;
  in production drop the `ports:` mapping entirely and keep MySQL on the
  service network). Restrict DB credentials to the backend service.
- [ ] `ddl-auto: validate` + Flyway `validate-on-migrate: true` stay on;
  deploy migrations as new `V<n>__…` files only — never edit a shipped one.
- [ ] Resource bounds: backend image sets `-XX:MaxRAMPercentage=75.0`;
  set container memory/CPU limits in your orchestrator and restart policy
  `unless-stopped` (already in Compose).

**Data protection**

- [ ] Back up **both** volumes on a schedule: `mysql_data` (logical dumps
  or volume snapshots) **and** `backend_storage` (document bytes are not in
  MySQL). Test a restore: empty volume → start → Flyway history intact →
  login works → a sample document downloads.
- [ ] Know the reset semantics: `docker compose down -v` destroys both
  volumes irrecoverably. Keep at least one backup off the host.
- [ ] Logs: correlation id is on every line (`%X{correlationId}`); ship
  `docker compose logs` / container stdout to your log aggregator and alert
  on backend healthcheck failures and Flyway validation errors at boot.

**Known production gaps to accept explicitly** (from the code, not vendor
text): no server-side enforcement of `must_change_password`, no absolute
refresh-session lifetime, no access-token revocation list (disable/lock the
account instead), no login rate limiting beyond per-account lockout, and
no S3/shared document storage (single backend replica owns
`/app/storage/documents`). Detail: [`authentication-and-authorization.md`](authentication-and-authorization.md)
§10 and README "Known limitations".
