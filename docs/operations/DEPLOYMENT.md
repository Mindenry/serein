# Deployment Guide

This guide covers the hosted Netlify deployment (currently live at <https://serein-studio.netlify.app>) and two self-hosted alternatives (Docker Compose and native processes). The application is **not** production-hardened; read the limitations in the README and the pre-production actions in `docs/security/SECURITY_CHECKLIST.md`.

## Option A — Netlify (current hosted deployment)

### Topology

```
Browser ──HTTPS──▶ Netlify CDN
                     ├─▶ static SPA (apps/web/.output/public; Nuxt 4.7, ssr: false)
                     ├─▶ Netlify Function "api"  /api/* → NestJS via serverless-http
                     └─▶ Netlify scheduled Function "maintenance" every 5 minutes
                                   │
                                   ├─▶ Neon PostgreSQL (pooled TLS connection, us-east-1)
                                   └─▶ no Redis (cache disabled, BullMQ off)
```

- Netlify's free plan on this account does not provide MySQL, Redis, Netlify DB (403 on database creation) or Netlify Server, so the API runs as a classic Netlify Function and the database is Neon PostgreSQL provisioned through the Vercel Marketplace (`serein-db` on team `mindenrys-projects`, free plan).
- The web app is built as a static SPA (`NUXT_SPA=true` → `nuxt generate`). Public pages render client-side; SSR is not used in this deployment.
- `apps/web` and `apps/api` share one origin. `netlify.toml` rewrites `/api/*` to `/.netlify/functions/api/:splat` with the original path preserved, and falls back all other routes to `/index.html`.
- Payment slips are stored in PostgreSQL (`payments.slip_data`, `bytea`) and streamed by `GET /api/v1/payments/:id/slip`, so the function needs no filesystem. Requests are capped by Netlify at 6 MB buffered (roughly 4.5 MB binary); the slip limit is 4 MB.
- Passwords use Argon2id through `hash-wasm` (WebAssembly). This removed the native `argon2` module from the function bundle; the bundle is a single CommonJS file built by `scripts/build-netlify-functions.mjs` (7.1 MB before compression). NestJS optional peer modules that SEREIN never calls (`class-validator`, `class-transformer`, websockets, microservices, fastify, `pg-native`) are replaced with tiny stubs at bundle time.

### Netlify configuration

`netlify.toml` at the repository root defines:

- Build command `pnpm build:netlify` (builds shared/types/api, bundles the function, runs `nuxt generate`).
- Publish directory `apps/web/.output/public`.
- Functions directory `netlify/functions-dist` (generated; gitignored) with esbuild bundling.
- Build environment: `NODE_VERSION=22`, `NUXT_SPA=true`, `NUXT_PUBLIC_SITE_URL=https://serein-studio.netlify.app`, `PNPM_FLAGS=--shamefully-hoist`.
- Redirects: `/api/*` → function `api` (force), `/*` → `/index.html` 200.
- Static headers: `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy`, a `Content-Security-Policy` on `/*`, and `Content-Type: application/manifest+json` for `/manifest.webmanifest`. Function responses set their own headers in code (Nest/Helmet).

### Remove the Netlify badge

On the free tier Netlify injected a `/.netlify/scripts/hud` script and a fixed `#nl-badge-frame` iframe titled "Powered by Netlify". The setting `built_with_badge_enabled=false` on the site disables it. Confirm with:

```bash
curl -s -H "Authorization: Bearer $NETLIFY_AUTH_TOKEN" \
  https://api.netlify.com/api/v1/sites/cc5b03ec-b816-49c8-a1a3-626ae4b2c784 | grep built_with_badge_enabled
# built_with_badge_enabled=false
```

`e2e/scripts/audit-live.mjs` also checks for the badge iframe, HUD frame, HUD script and branding text in the rendered page. If a new site is created, set the property once (`PATCH /api/v1/sites/{site_id}` with `{"built_with_badge_enabled": false}`).

### Environment variables (Netlify site settings, functions/runtime scope)

| Variable | Value / purpose |
| --- | --- |
| `DATABASE_URL` | Neon pooled PostgreSQL URL with TLS (`sslmode=require`). Secret. |
| `JWT_ACCESS_SECRET` | Random ≥ 32 characters (current value is 96 hex characters). Secret. |
| `MAINTENANCE_SECRET` | Random secret shared with the scheduled function. Secret. |
| `WEB_ORIGIN` | `https://serein-studio.netlify.app` (CORS allow-list). |
| `API_PREFIX` | `api/v1` |
| `COOKIE_SECURE` | `true` |
| `APP_TIMEZONE` | `Asia/Bangkok` |
| `MAX_UPLOAD_BYTES` | `4194304` (4 MB) |
| `DB_POOL_MAX` | `3` (small pool per function instance; Neon pooler handles fan-out) |
| `ENABLE_JOBS` | `false` (no Redis in serverless) |
| `ALLOW_SEED` | `false` |
| `PAYMENT_PROVIDER` | `sandbox` |
| `SANDBOX_PROMPTPAY_ID` | `0000000000000` |
| `API_DOCS` | `false` (Swagger UI needs static assets; disabled in the function) |
| `AWS_LAMBDA_JS_RUNTIME` | `nodejs22.x` |
| `RESEND_API_KEY` | Optional. Resend API key for password-reset and email-verification mail. When empty (current state) the app runs in demo mode: the link is returned to the UI and labelled instead of emailed. |
| `MAIL_FROM` | Optional. Verified sender for Resend, e.g. `SEREIN Studio <hello@your-domain>`. Required together with `RESEND_API_KEY` to leave demo mode. |

Do not set `NODE_ENV=production` globally for builds; Netlify installs dev dependencies for the build. `NODE_ENV` defaults to `development` inside the function, which only affects debug logging.

### Deploy and redeploy

Manual deploy from this machine (Netlify CLI login already stored on this host):

```bash
NETLIFY_SITE_ID=cc5b03ec-b816-49c8-a1a3-626ae4b2c784 pnpm deploy:netlify
```

`scripts/deploy-netlify.mjs` runs `pnpm build:netlify` with `NUXT_SPA=true`, stages `dist` and `functions` in a temporary directory outside the git repository, and runs `netlify deploy --prod --no-build` with absolute paths. Staging outside the repository matters: Netlify CLI otherwise treats the parent git repository as the site root and looks for the publish directory in the wrong place, and its workspace picker does not accept the repository root in a pnpm monorepo.

Continuous deployment from Git also works: connect the repository to the `serein-studio` site and set `DATABASE_URL`, `JWT_ACCESS_SECRET` and the other runtime variables in the Netlify UI. `netlify.toml` supplies the build and routing settings.

### Database migrations and seed on Neon

Apply new migrations to Neon **before** deploying code that reads the new schema (`0001` adds the `reviews` table). The production `DATABASE_URL` is stored in the Netlify site environment; `npx netlify-cli env:list --context production --json --site cc5b03ec-b816-49c8-a1a3-626ae4b2c784`, run from a directory outside the pnpm workspace so the CLI does not prompt for a project, prints it without touching the repository.

```bash
# Apply migrations (idempotent, forward-only)
DATABASE_URL='postgresql://...neon...' pnpm --filter @serein/api exec tsx src/db/migrate.ts

# Demo data: seed locally, then load a schema+data dump into Neon
pg_dump -h 127.0.0.1 -U serein -d serein --no-owner --no-privileges -f serein-dump.sql
psql '<neon-unpooled-url>' -v ON_ERROR_STOP=1 -c "DROP SCHEMA IF EXISTS drizzle CASCADE; DROP SCHEMA public CASCADE; CREATE SCHEMA public;"
psql '<neon-unpooled-url>' -v ON_ERROR_STOP=1 -f serein-dump.sql
```

Running `src/db/seed.ts` directly against Neon works but is slow: the script issues many small inserts in one transaction, which took longer than 25 minutes over the transatlantic link, whereas the dump restores in seconds. Migrations run in a few seconds.

### Post-deploy checks

```bash
curl -fsS https://serein-studio.netlify.app/api/v1/health
curl -fsS https://serein-studio.netlify.app/api/v1/health/ready
# Expect {"status":"ready","checks":{"database":"up","redis":"disabled"}}

node e2e/scripts/remote-smoke.mjs https://serein-studio.netlify.app
node e2e/scripts/audit-live.mjs https://serein-studio.netlify.app
node e2e/scripts/axe-audit.mjs https://serein-studio.netlify.app

# Full journeys against the deployed site (mutates demo data; restore the dump afterwards if needed)
E2E_BASE_URL=https://serein-studio.netlify.app pnpm --filter @serein/e2e exec playwright test --config=playwright.remote.config.ts
```

Also verify:
- Login sets `Secure; HttpOnly` cookies on the site domain and `/api/v1/auth/me` succeeds.
- An owner can load `/admin`, staff reach `/staff`, customers reach `/account` and `/booking`.
- `POST /api/v1/internal/maintenance` returns 401 without `x-maintenance-secret` and 200 with the secret.
- Netlify's Functions tab lists `api` and `maintenance`; scheduled runs every 5 minutes appear in function logs (observed returning 200 about every five minutes).
- Static responses carry the CSP and framing headers, and `/og-image.jpg` (1200x630 JPEG) plus Open Graph/Twitter meta tags are present in the generated HTML.

### Operation limits on Netlify

- Function execution: 60 seconds synchronous; 30 seconds scheduled; 6 MB buffered request/response.
- Cold starts: the first request after idle starts NestJS and opens a PostgreSQL connection (roughly 1–3 seconds observed).
- No Redis: `CacheService` no-ops, public business info is read from PostgreSQL each time, and BullMQ is not registered (`ENABLE_JOBS=false`). Holds and appointment expiry are still enforced when checked; the scheduled maintenance function cleans them up within 5 minutes.
- Rate limits use in-memory Throttler storage per warm function instance; limits are approximate across instances.
- Neon free plan: review compute/storage limits, autosuspend and retention with Neon before storing real customer data.
- Neon was provisioned through the Vercel Marketplace on team `mindenrys-projects` (project `serein-infra`, resource `serein-db`) and connected to that project so the connection string could be read with `vercel env pull`. That Vercel project is only an access bridge; nothing is deployed there.

## Option B — Container images (Docker Compose)

Files: `infra/docker/Dockerfile.api`, `infra/docker/Dockerfile.web`, `infra/docker/docker-compose.yml`, `infra/docker/postgres-init/00-databases.sql`, `.dockerignore`.

```bash
# From the repository root
docker compose -f infra/docker/docker-compose.yml --profile full up -d --build

# Create/migrate the schema and (for a demo environment only) seed data
docker compose -f infra/docker/docker-compose.yml --profile full run --rm api pnpm exec tsx src/db/migrate.ts
docker compose -f infra/docker/docker-compose.yml --profile full run --rm api pnpm exec tsx src/db/seed.ts
```

- Web: <http://localhost:3000>; API: <http://localhost:3001>; Swagger via web: <http://localhost:3000/api/docs>.
- PostgreSQL 18 listens on host port 5432 (`serein` / `serein_dev`), Redis on 6379. The init script creates `serein_test` in addition to the primary `serein` database.
- The `api` service runs `migrate` on start; `seed` is intentionally manual and refuses to overwrite existing data.
- The `full` profile is for local/demo use. For real deployments set real secrets and TLS as described below.

**Verification status:** the Compose file passes `docker compose config`. The images were not built in the build environment because Docker Desktop was unstable there; the same pnpm install/build steps passed locally (see `docs/testing/TEST_RESULTS.md`).

## Option C — Native processes

### 1. Build artefacts

```bash
corepack enable
pnpm install --frozen-lockfile
pnpm build
```

Outputs:
- API: `apps/api/dist/` (entry `dist/main.js`)
- Web: `apps/web/.output/` (entry `.output/server/index.mjs`; self-contained Nitro server, SSR enabled by default)

### 2. Environment

Copy `.env.example` and set at least:

```dotenv
NODE_ENV=production
API_PORT=3001
API_PREFIX=api/v1
WEB_ORIGIN=https://serein.example.com
DATABASE_URL=postgresql://serein:<strong-password>@<postgres-host>:5432/serein?sslmode=require
DB_POOL_MAX=10
REDIS_URL=redis://:<redis-password>@<redis-host>:6379
JWT_ACCESS_SECRET=<48+ random bytes, e.g. openssl rand -hex 48>
JWT_ACCESS_TTL_SECONDS=900
REFRESH_TOKEN_TTL_DAYS=7
COOKIE_SECURE=true
COOKIE_DOMAIN=.serein.example.com   # omit if host-only cookies are preferred
APP_TIMEZONE=Asia/Bangkok
MAX_UPLOAD_BYTES=4194304
MAINTENANCE_SECRET=<random hex>
PAYMENT_PROVIDER=sandbox
SANDBOX_PROMPTPAY_ID=0000000000000
ALLOW_SEED=false
ENABLE_JOBS=true
NUXT_API_INTERNAL_URL=http://127.0.0.1:3001
NUXT_PUBLIC_SITE_URL=https://serein.example.com
```

- `NODE_ENV=production` + `ALLOW_SEED=false` makes seeding refuse to run unless explicitly overridden with `ALLOW_SEED=true`.
- The API validates environment variables at boot and fails fast if required values are missing or malformed. TLS is enabled automatically for PostgreSQL URLs that contain `sslmode=require` or a Neon host.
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

`client_max_body_size` must allow a 4 MB slip plus multipart overhead. Ensure the proxy passes cookies and `Set-Cookie` unchanged and does not cache `/api/**`.

### 6. Post-deploy checks

```bash
curl -fsS https://serein.example.com/api/v1/health
curl -fsS https://serein.example.com/api/v1/health/ready
# With Redis: {"status":"ready","checks":{"database":"up","redis":"up"}}
# Without Redis: {"status":"ready","checks":{"database":"up","redis":"disabled"}}
```

- Login sets `Secure`, `HttpOnly` cookies and the browser shows them under the site domain.
- An owner can load `/admin`, a staff account reaches `/staff`, and `/api/docs` opens.
- A sandbox payment can be submitted and approved end-to-end.

## Health, logging and operations

- **Liveness:** `GET /api/v1/health` (no dependencies).
- **Readiness:** `GET /api/v1/health/ready` returns 200 when PostgreSQL answers `SELECT 1` and Redis is either up or not configured (`disabled`); otherwise 503 with per-check status.
- **Logs:** JSON to stdout/stderr (`StructuredLogger`, request interceptor with method/path/status/duration/user, BullMQ job events). Netlify shows them under Functions logs.
- **Background jobs:** with Redis and `ENABLE_JOBS=true`, BullMQ repeatable jobs run inside the API process. With `ENABLE_JOBS=false`, the queue is not registered; call `POST /api/v1/internal/maintenance` with `x-maintenance-secret` on a schedule (the Netlify scheduled function does this every 5 minutes).
- **Uploads:** payment slips are rows in PostgreSQL (`payments.slip_data`); no uploads directory is needed. Back up the database instead.
- **Assets and share previews:** `apps/web/public/robots.txt` disallows `/admin`, `/account`, `/staff`, `/api/`, `/cart` and `/checkout` and points to `/sitemap.xml`; `sitemap.xml` lists the public pages plus the seeded service and product slugs. Regenerate the sitemap when the catalogue changes. `og-image.jpg` (1200x630) is referenced by the Open Graph and Twitter meta tags in `nuxt.config.ts`. Static responses include the Content-Security-Policy from `netlify.toml`.
- **Audits:** run `node e2e/scripts/audit-live.mjs` and `node e2e/scripts/axe-audit.mjs` against the deployed URL; current results and remaining gaps are in `docs/testing/LIVE_AUDIT.md` (last run: 51 pages / 48 checks / 64 links, axe 0 violations on 22 pages).

## Scaling notes

| Concern | Current behaviour | What to change before scaling API replicas |
| --- | --- | --- |
| Rate limiting | In-memory Throttler storage per process/function instance | Use a shared Redis-backed `ThrottlerStorage`. |
| Slips | PostgreSQL `bytea`, served through an authorised endpoint | Already shared across instances; consider object storage if slips grow large. |
| Jobs | BullMQ inside the API process, or one scheduled function | Separate worker process/replica and disable scheduling on HTTP-only replicas. |
| Sessions | Stateless JWT + PostgreSQL refresh tokens | Already shareable across replicas. |
| Cache | Redis `public:business` when configured; no-op on serverless | No change needed. |
| Function pool | `DB_POOL_MAX=3` per function instance | Use Neon's pooled connection string (already configured) and monitor connection counts. |

## Rollback

1. Keep previous API and web build artefacts (`dist`, `.output`, function bundle) by release directory, container tag or Netlify deploy.
2. On Netlify, use **Deploys → Publish deploy** on a previous successful deploy, or run `pnpm deploy:netlify` from the previous commit/state.
3. Database migrations are forward-only SQL files. Before deploying a release with new migrations, take a backup (`BACKUP_RESTORE.md`). Restoring a previous dump is the reliable rollback for data.
4. Rolling back application code may require a compensating migration if the new schema is incompatible with the old code; none of the current migrations drop or rename columns.

## External services and credentials required for a real launch

| Service | Needed for | Current state |
| --- | --- | --- |
| Payment gateway (e.g. Omise, 2C2P, Stripe) | Real PromptPay/card/bank payments, webhooks, refunds | Adapter interface only; sandbox provider active. |
| SMTP or email API | Email verification, password reset, reminders, receipts | Not integrated (in-app notifications only). |
| SMS provider | Appointment reminders by SMS | Not integrated. |
| Paid managed PostgreSQL | Production SLA, backups, higher limits | Neon free plan provisioned through Vercel Marketplace. |
| Object storage | Optional: move large slip volumes out of the database | Slips stored in PostgreSQL `bytea`. |
| Managed Redis 7.4 | Shared cache, distributed rate limits, BullMQ on serverless | Not used on Netlify; provided in Docker Compose and native setup. |
| TLS certificate + DNS | HTTPS and secure cookies | Netlify provides TLS on `netlify.app`; use a custom domain for production. |
| Error tracking / metrics | Production observability | Structured logs only. |
