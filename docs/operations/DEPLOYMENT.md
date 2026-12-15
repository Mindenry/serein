# Deployment Guide

This guide describes a practical single-instance deployment of the code in this repository. It does **not** claim the application is production-hardened; read the limitations in the README and the pre-production actions in `docs/security/SECURITY_CHECKLIST.md`.

## Topology

```
Internet ──TLS──▶ Reverse proxy / load balancer
                    ├─▶ web  (Nuxt SSR + Nitro proxy)  :3000
                    └─▶ api  (NestJS)                   :3001  (private)
                              ├─▶ MySQL 8.4 (managed)
                              └─▶ Redis 7.4 (managed)
```

- Browser traffic only needs to reach `web`. The Nuxt server proxies `/api/**` to `NUXT_API_INTERNAL_URL` (the API), so auth cookies stay first-party and the API can remain on a private network.
- Swagger is reachable through the same proxy at `https://<host>/api/docs`.
- One API instance is the supported topology for this release: BullMQ workers run inside the API process, rate limiting is in-memory, and payment slips are written to local disk.

## Option A — Container images (Docker Compose)

Files: `infra/docker/Dockerfile.api`, `infra/docker/Dockerfile.web`, `infra/docker/docker-compose.yml`, `.dockerignore`.

```bash
# From the repository root
docker compose -f infra/docker/docker-compose.yml --profile full up -d --build

# Create/migrate the schema and (for a demo environment only) seed data
docker compose -f infra/docker/docker-compose.yml --profile full run --rm api pnpm exec tsx src/db/migrate.ts
docker compose -f infra/docker/docker-compose.yml --profile full run --rm api pnpm exec tsx src/db/seed.ts
```

- Web: <http://localhost:3000>; API: <http://localhost:3001>; Swagger via web: <http://localhost:3000/api/docs>.
- The `api` service runs `migrate` on start; `seed` is intentionally manual and refuses to overwrite existing data.
- The `full` profile is intended for local/demo use. For real deployments, set real secrets and TLS as described below.
- The Compose MySQL init script creates `serein` and `serein_test` and grants them to the `serein` user.

**Verification status:** the Compose file passes `docker compose config`. The images were not built in the build environment because Docker Desktop was unstable there; the same pnpm install/build steps passed locally (see `docs/testing/TEST_RESULTS.md`).

## Option B — Native processes

### 1. Build artefacts

```bash
corepack enable
pnpm install --frozen-lockfile
pnpm build
```

Outputs:
- API: `apps/api/dist/` (entry `dist/main.js`)
- Web: `apps/web/.output/` (entry `.output/server/index.mjs`; self-contained Nitro server)

### 2. Environment

Copy `.env.example` and set at least:

```dotenv
NODE_ENV=production
API_PORT=3001
API_PREFIX=api/v1
WEB_ORIGIN=https://serein.example.com
DATABASE_URL=mysql://serein:<strong-password>@<mysql-host>:3306/serein
REDIS_URL=redis://:<redis-password>@<redis-host>:6379
JWT_ACCESS_SECRET=<48+ random bytes, e.g. openssl rand -hex 48>
JWT_ACCESS_TTL_SECONDS=900
REFRESH_TOKEN_TTL_DAYS=7
COOKIE_SECURE=true
COOKIE_DOMAIN=.serein.example.com   # omit if host-only cookies are preferred
APP_TIMEZONE=Asia/Bangkok
UPLOAD_DIR=/var/lib/serein/uploads
MAX_UPLOAD_BYTES=5242880
PAYMENT_PROVIDER=sandbox
SANDBOX_PROMPTPAY_ID=0000000000000
ALLOW_SEED=false
ENABLE_JOBS=true
NUXT_API_INTERNAL_URL=http://127.0.0.1:3001
NUXT_PUBLIC_SITE_URL=https://serein.example.com
```

- `NODE_ENV=production` + `ALLOW_SEED=false` makes seeding refuse to run unless explicitly overridden with `ALLOW_SEED=true`.
- The API validates environment variables at boot and fails fast if required values are missing or malformed.
- Do not put real secrets in `.env` committed to git; inject them via the host's secret mechanism or an uncommitted environment file readable only by the service user.

### 3. Database migration and seed

```bash
pnpm --filter @serein/api exec tsx src/db/migrate.ts
# Demo/staging only:
ALLOW_SEED=true pnpm --filter @serein/api exec tsx src/db/seed.ts
```

Migrations are idempotent and never drop data. Never run `db:reset` against production (it also refuses when `NODE_ENV=production`).

### 4. Start processes

Use a process supervisor (systemd, PM2, container orchestrator):

```bash
# API
cd apps/api && NODE_ENV=production node dist/main.js

# Web (second service)
cd apps/web && NODE_ENV=production HOST=127.0.0.1 PORT=3000 node .output/server/index.mjs
```

The Nuxt server reads runtime config keys from `NUXT_API_INTERNAL_URL` and `NUXT_PUBLIC_SITE_URL` at runtime; the API base used by the browser is always `/api/v1`.

### 5. Reverse proxy (example, Nginx)

```nginx
server {
  listen 443 ssl http2;
  server_name serein.example.com;
  # ssl_certificate ...; ssl_certificate_key ...;

  client_max_body_size 6m;

  location / {
    proxy_pass http://127.0.0.1:3000;
    proxy_http_version 1.1;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Real-IP $remote_addr;
  }
}
```

`client_max_body_size` must allow a 5 MB slip plus multipart overhead. Ensure the proxy passes cookies and `Set-Cookie` unchanged and does not cache `/api/**`.

### 6. Post-deploy checks

```bash
curl -fsS https://serein.example.com/api/v1/health
curl -fsS https://serein.example.com/api/v1/health/ready
# Expect {"status":"ready","checks":{"database":"up","redis":"up"}}
```

Also verify:
- `https://serein.example.com/` loads with assets and fonts.
- Login sets `Secure`, `HttpOnly` cookies and the browser shows them under the site domain.
- An owner can load `/admin`, a staff account reaches `/staff`, and `/api/docs` opens.
- A sandbox payment can be submitted and approved end-to-end.
- Logs are structured JSON and contain no secrets.

## Health, logging and operations

- **Liveness:** `GET /api/v1/health` (no dependencies).
- **Readiness:** `GET /api/v1/health/ready` returns 200 only when MySQL answers `SELECT 1` and Redis responds to `PING`; otherwise 503 with per-check status.
- **Logs:** JSON to stdout/stderr (`StructuredLogger`, request interceptor with method/path/status/duration/user, BullMQ job events). Ship stdout/stderr to your log platform.
- **Background jobs:** enabled with `ENABLE_JOBS=true`; four repeatable BullMQ jobs are registered on boot (see architecture doc). Run a single API instance or designate one scheduler instance to avoid redundant job registrations.
- **Uploads:** persist `UPLOAD_DIR` on durable storage (volume) and include it in backups or replace local storage with an object-storage adapter.

## Scaling notes

| Concern | Current behaviour | What to change before scaling API replicas |
| --- | --- | --- |
| Rate limiting | In-memory Throttler storage per process | Use a Redis-backed `ThrottlerStorage`. |
| Slips | Local disk under `UPLOAD_DIR` | Shared volume or private object storage with signed/streamed access. |
| Jobs | Scheduler + worker inside the API process | Separate worker process/replica and disable scheduling on HTTP-only replicas. |
| Sessions | Stateless JWT + MySQL refresh tokens | Already shareable across replicas. |
| Cache | Redis `public:business` shared. | No change needed. |
| File upload / request body limit | API and reverse proxy must both allow ≥ 5 MB multipart. | Keep proxy limit aligned. |

## Rollback

1. Keep previous API and web build artefacts (`dist`, `.output`) by release directory or container tag.
2. Database migrations are forward-only SQL files. Before deploying a release with new migrations, take a backup (`BACKUP_RESTORE.md`). Rolling back application code may require a compensating migration if the new schema is incompatible with the old code; none of the current migrations drop or rename columns.
3. Restore the previous web/API artefacts and, if needed, restore the database dump.

## External services and credentials required for a real launch

| Service | Needed for | Current state |
| --- | --- | --- |
| Payment gateway (e.g. Omise, 2C2P, Stripe) | Real PromptPay/card/bank payments, webhooks, refunds | Adapter interface only; sandbox provider active. |
| SMTP or email API | Email verification, password reset, reminders, receipts | Not integrated (in-app notifications only). |
| SMS provider | Appointment reminders by SMS | Not integrated. |
| Object storage | Durable, shared payment slip storage | Local disk. |
| Managed MySQL 8.4 and Redis 7.4 | Persistence, queue, cache | Docker Compose or native services documented. |
| TLS certificate + DNS | HTTPS and secure cookies | Provided by your reverse proxy. |
| Error tracking / metrics | Production observability | Structured logs only. |
