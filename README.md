# SEREIN — Beauty & Wellness Commerce and Booking Platform

SEREIN is a full-stack, single-branch beauty and wellness business platform: a public editorial storefront, an online shop with inventory and coupons, an appointment booking engine with concurrency-safe holds, a reviewable (sandbox) payment and refund flow, customer accounts with membership points and rewards, a staff studio portal, and an operational admin dashboard with reporting.

The visual direction is **quiet luxury / modern editorial**: warm paper background, forest green, sage and bronze, Instrument Serif headlines, IBM Plex Sans with IBM Plex Sans Thai fallback. The public site and the back-office share one brand but use different layouts built for their jobs.

> **Demonstration build.** Payments use a clearly labelled `DEMO / SANDBOX` provider and never move real money. All customers, orders, testimonials and staff records in the seed are synthetic. Do not enter real payment slips or personal data.

**Live deployment:** <https://serein-studio.netlify.app> — Nuxt static SPA + NestJS API function + scheduled maintenance function on Netlify, backed by a Neon PostgreSQL database. See [Deployment on Netlify](#deployment-on-netlify).

---

## Screenshots

| Public storefront | Booking wizard |
| --- | --- |
| ![Homepage](docs/screenshots/home.png) | ![Booking](docs/screenshots/booking-step1.png) |
| **Admin dashboard** | **Admin calendar** |
| ![Admin dashboard](docs/screenshots/admin-dashboard.png) | ![Admin calendar](docs/screenshots/admin-calendar.png) |
| **Payments & slip review** | **Staff studio** |
| ![Payments](docs/screenshots/admin-payments.png) | ![Staff portal](docs/screenshots/staff-portal.png) |

More captures (account, membership, products, inventory, reports, mobile) are in [`docs/screenshots/`](docs/screenshots).

---

## Feature overview

### Public website and e-commerce
- Pages: home, about, treatments list/detail, shop list/detail, booking, cart, checkout, contact, locations, promotions, policies, login, register, 404/error page.
- Database-driven catalogue: 28 products with variants, 12 services, categories, featured flags, testimonials and promotions.
- Search, category filters, sorting, pagination, stock status, variant selection, responsive editorial layouts and SEO titles/descriptions.
- Cart kept per device (persisted in `localStorage`), server-side quote endpoint, coupon validation, delivery vs. store pickup, shipping threshold.
- Checkout requires an authenticated customer, supports saved or new addresses, generates an idempotency key per attempt and sends **no client-side prices**. The backend recomputes every line from the database.
- Orders reserve stock, create a pending payment, enforce legal status transitions, snapshot item prices, keep status history, cancel/release unpaid orders and award loyalty points only on completion.

### Booking engine
- Treatment → practitioner (or "any available") → date & time → review → **10-minute hold** → confirm.
- Availability is computed on the server from weekly schedules, breaks, approved leave/blocked time, existing appointments (including 15-minute reset buffers), active holds and service duration.
- Overlap protection uses a PostgreSQL transaction, a `SELECT ... FOR UPDATE` row lock on the staff row and `READ COMMITTED` revalidation. Two simultaneous requests for the same practitioner and time produce exactly one `201` and one `409` (covered by an automated test).
- Holds are consumed when an appointment is created; unconsumed holds expire after 10 minutes. Pending-payment appointments expire after their payment window unless a slip is awaiting staff review. Housekeeping runs through BullMQ when Redis is available, or through the scheduled Netlify Function calling `POST /api/v1/internal/maintenance` on serverless deployments.
- Customers can reschedule (server-revalidated) and cancel; staff and receptionists can reschedule/cancel, check in, start and complete services, or record a no-show from the admin workspace.

### Payments, refunds and deposits
- Provider abstraction (`PaymentProvider`) with a single `sandbox` implementation clearly labelled `DEMO / SANDBOX` in the UI, API, QR payload and audit logs.
- Methods: PromptPay QR (sandbox payload rendered as a QR image — not payable by a banking app), bank transfer (demo instructions), sandbox card.
- Payment records, references, transfer references (unique), deposit vs. balance purpose, slip upload (PNG/JPEG/WebP/PDF verified by magic bytes, max 4 MB), customer submission, staff approval/rejection, resubmission after rejection and duplicate-reference protection.
- Approving a payment is the **only** way an order becomes `PAID` or a pending-payment appointment becomes `CONFIRMED`; staff cannot approve an unsubmitted payment.
- Partial and full sandbox refunds with over-refund guards; full refunds mark orders refunded, reverse loyalty points, cancel upcoming appointments and write `REFUNDED` / `PARTIALLY_REFUNDED` states. Every transition is recorded in `payment_audit_logs`.
- Slips are stored as `bytea` in PostgreSQL (`payments.slip_data`) and streamed through an authorised endpoint. They are readable only by the owning customer and authorised staff, so the API works on stateless serverless runtimes without an uploads volume.

### Accounts, membership and loyalty
- Registration, login, logout, logout-all, password change (revokes sessions), profile, addresses, notifications, activity log, order/appointment/payment history.
- Membership tiers (Member / Silver / Gold by lifetime points), configurable earn rate and expiry days, points ledger, expiry job, duplicate-earn prevention via a unique `(order_id, type)` index.
- Reward catalogue; redemption (transactional, row-locked) issues a single-use coupon code; unused reward coupons are restored when an unpaid linked order/appointment is cancelled.
- No points are awarded for unpaid, cancelled or refunded orders; reversing a completed order's refund reverses its points.

### Staff, inventory, promotions, admin and reports
- Staff profiles, assigned services, bookable flag, weekly rota + breaks, leave/blocked-time management and staff-submitted requests. Staff use a dedicated `/staff` portal limited to their own appointments and rota.
- Inventory per variant with SKU, barcode, cost/selling price, on-hand, reserved, available and low-stock threshold. Every change writes a movement (`PURCHASE_IN`, `SALE_OUT`, `RETURN_IN`, `ADJUSTMENT`, `RESERVED`, `RELEASED`). Negative on-hand stock is blocked.
- Coupons: percentage/fixed, min spend, max discount, scopes (all/products/services, optional specific item), date window, total and per-customer limits, members-only flag. Redemption counts are checked under a coupon row lock.
- Admin modules: dashboard, week calendar, appointments, orders, customers, products + variants, categories, inventory + movements + suppliers, services, staff, schedules, payments, promotions, membership/rewards, reports, settings/testimonials/contact inbox, audit logs.
- Reports are computed live for a date range: revenue, product sales, service sales, staff performance, appointments, customers and inventory. CSV export is available for every report. Definitions are shown above results; e.g. **net revenue = captured payments approved in range − completed refunds processed in range**, while **completed service value** is the total of completed appointments and is reported separately from cash collected online.
- Dashboard metrics are aggregated from the database; empty datasets render meaningful empty states.

### Security and platform
- Argon2id password hashing through `hash-wasm` (WebAssembly, standard PHC strings); short-lived access JWT (15 min default) and rotating refresh tokens (7 days) hashed at rest, with reuse detection that revokes the token family.
- Access cookies are `httpOnly`, `SameSite=Lax`, configurable `Secure`; refresh cookie is scoped to `/api/v1/auth`; CSRF uses double-submit (`serein_csrf` cookie + `X-CSRF-Token`) for cookie-authenticated mutations.
- Password change and "sign out everywhere" invalidate outstanding access tokens immediately (`sessionInvalidBefore`), as well as refresh tokens.
- Role- and permission-based guards run on the backend for every protected route; the UI also hides unavailable actions.
- Zod validation, rate limiting, Helmet headers, CORS allow-list, structured JSON logs, global exception filter, audit logs for sensitive operations.
- PostgreSQL 18 with Drizzle migrations (`drizzle-orm/pg-core`); optional Redis 7.4 for cache (public business info) and BullMQ maintenance jobs (hold cleanup, appointment expiry, reminders, loyalty expiry). The hosted Netlify deployment runs without Redis: the cache no-ops and a scheduled Netlify Function runs the maintenance work.
- Deployment: static SPA on Netlify CDN, NestJS packaged as a single Netlify Function behind `/api/*` (`serverless-http`), Neon PostgreSQL (via the Vercel Marketplace) for data, and a scheduled Netlify Function every 5 minutes for housekeeping. A local Docker Compose stack is also provided.

---

## Technology stack

| Layer | Choice |
| --- | --- |
| Monorepo | pnpm workspaces + Turborepo |
| Web | Nuxt 3 (3.21) / Vue 3 / TypeScript, hand-built CSS design system, self-hosted Fontsource fonts (Instrument Serif, IBM Plex Sans, IBM Plex Sans Thai) |
| API | NestJS 11 / TypeScript (CommonJS build), Swagger/OpenAPI at `/api/docs` |
| Database | PostgreSQL 18 (Neon in the hosted deployment), Drizzle ORM (`drizzle-orm/pg-core`) + drizzle-kit SQL migrations (`decimal(12,2)` money, `timestamptz` UTC datetimes, `jsonb`, `bytea`) |
| Cache / jobs | Optional Redis 7.4 + ioredis + BullMQ repeatable jobs; Netlify scheduled function + `/internal/maintenance` endpoint when Redis is absent |
| Auth | Custom email/password, Argon2id via `hash-wasm` (WASM), `@nestjs/jwt`, rotating refresh sessions, CSRF double submit |
| Validation | Zod schemas shared by API pipes and frontend forms |
| Tests | Vitest + Supertest (API integration with SWC decorator metadata), Vitest (shared/web units), Playwright (E2E local and against the deployed site) |
| Infra | Netlify (static SPA + API function + scheduled function), Neon PostgreSQL, Dockerfiles, Docker Compose, GitHub Actions |

---

## Architecture at a glance

```
LOCAL DEVELOPMENT                         HOSTED ON NETLIFY (https://serein-studio.netlify.app)
┌──────────────────────────┐              ┌─────────────────────────────────────────────┐
│ apps/web (Nuxt 3 SSR)    │              │ Static SPA (Nuxt generate, ssr: false)      │
│  pages/ components/ ...  │              │   └─ /api/* rewrite → Netlify Function "api"│
│  server/api/[...path].ts │              │        └─ serverless-http → NestJS app       │
│  proxy → NestJS :3001    │              │ Scheduled Function "maintenance" every 5 min │
└────────────┬─────────────┘              └──────────────────────┬──────────────────────┘
             │                                                   │ TLS
             ▼                                                   ▼
┌──────────────────────────┐              ┌─────────────────────────────────────────────┐
│ apps/api (NestJS)        │              │ Neon PostgreSQL (pooled, us-east-1)        │
│  common/ guards, cache   │              │ slips in bytea, no Redis (cache disabled,   │
│  db/ schema, migrations  │              │ BullMQ off, maintenance via scheduled fn)   │
│  modules/ auth, catalog, │              └─────────────────────────────────────────────┘
│  inventory, promotions,  │
│  payments, orders,       │              Local infrastructure (optional for Redis/jobs):
│  booking, staff,         │              PostgreSQL 18 on :5432, Redis on :6379,
│  customers, membership,  │              Memurai or Docker Compose.
│  settings, reports,      │
│  notifications, audit,   │
│  health, jobs,           │
│  maintenance             │
└────────────┬─────────────┘
             ▼
PostgreSQL 18 (source of truth) + optional Redis (cache, BullMQ)
```

Shared packages: `@serein/shared` (permissions, statuses, money/coupon/time helpers, Zod schemas), `@serein/types` (view-model/DTO types), `@serein/config` (ESLint/TS config). The NestJS app is bootstrapped once by `apps/api/src/bootstrap.ts` and reused by `main.ts` (standalone server) and `serverless.ts` (Netlify Function via `serverless-http`).

See [docs/architecture/SYSTEM_ARCHITECTURE.md](docs/architecture/SYSTEM_ARCHITECTURE.md) for module boundaries, booking concurrency, payment state machines and request flows.

---

## Repository structure

```
apps/
  api/                 NestJS API, Drizzle schema/migrations, seed, tests
  web/                 Nuxt 3 storefront, account, admin and staff portal
packages/
  shared/              Shared pure logic and schemas (Vitest unit tests)
  types/               Shared TypeScript DTO/view types
  config/              Shared ESLint + base tsconfig
e2e/                   Playwright journeys, fixtures, screenshot and remote smoke scripts
netlify/               Netlify Function source (maintenance schedule); generated bundles go to netlify/functions-dist
scripts/               build-netlify-functions.mjs, deploy-netlify.mjs
infra/docker/          Dockerfiles, Docker Compose, PostgreSQL init script
docs/                  architecture, database, api, testing, security, operations, product, screenshots
.github/workflows/     CI pipeline
netlify.toml           Netlify build, functions, redirects and headers
```

---

## Local setup

### Prerequisites

- Node.js ≥ 22, pnpm 10
- PostgreSQL 18 (Docker Compose or a native service). Redis 7 is optional for local development; keep it running if you want the cache and BullMQ jobs. Without Redis, set `REDIS_URL=` and `ENABLE_JOBS=false`.
- Playwright Chromium for E2E (`pnpm --filter @serein/e2e exec playwright install chromium`)

This workspace was verified on Windows with native PostgreSQL 18.6 (`localhost:5432`, role `serein` / password `serein_dev`, databases `serein` and `serein_test`) and Memurai (Redis-compatible on `localhost:6379`). Docker Desktop was unstable on this host; see the limitation note under Deployment.

### 1. Start infrastructure

**Option A — Docker Compose:**

```bash
docker compose -f infra/docker/docker-compose.yml up -d
```

PostgreSQL 18 listens on `localhost:5432` (`serein` / `serein_dev`; `POSTGRES_PASSWORD` overrides the password), Redis on `localhost:6379`. The init script creates `serein` and `serein_test`.

**Option B — native PostgreSQL:** run PostgreSQL 18 on `5432` and create the role and databases:

```sql
CREATE ROLE serein LOGIN PASSWORD 'serein_dev' CREATEDB;
CREATE DATABASE serein OWNER serein;
CREATE DATABASE serein_test OWNER serein;
```

### 2. Configure environment

```bash
cp .env.example .env
```

Generate a real `JWT_ACCESS_SECRET` for anything beyond local use (`openssl rand -hex 48`). Default values match Docker Compose/native ports above. `MAINTENANCE_SECRET` can stay empty locally; the production deployment sets it so the scheduled function can call the maintenance endpoint.

### 3. Install, migrate, seed

```bash
pnpm install
pnpm db:migrate
pnpm db:seed
```

`db:seed` refuses to overwrite an existing database. To rebuild demo data explicitly:

```bash
pnpm db:reset -- --yes     # drops and recreates the PostgreSQL database named in DATABASE_URL
pnpm db:migrate
pnpm db:seed
```

Seeding is restricted to development/demo environments (`ALLOW_SEED=true` or non-production) and is deterministic (fixed IDs, relative dates). On the hosted Neon database the seed was loaded by restoring a `pg_dump` from a locally seeded database, because the seed script's many small inserts are slow over a transatlantic connection; either method produces the same data.

### 4. Run in development

```bash
pnpm dev          # API on http://localhost:3001, web on http://localhost:3000
# or individually
pnpm dev:api
pnpm dev:web
```

- Storefront: <http://localhost:3000>
- Admin: <http://localhost:3000/admin> (use an owner/manager/reception account)
- Staff portal: <http://localhost:3000/staff> (use a staff account)
- Swagger: <http://localhost:3000/api/docs> (proxied) or <http://localhost:3001/api/docs>
- Health: `GET /api/v1/health`, readiness: `GET /api/v1/health/ready`

Locally, browser requests go to the same-origin Nuxt server route `/api/**`, which proxies to the API using `NUXT_API_INTERNAL_URL`. In the hosted SPA, the browser calls `/api/**` on the same origin and Netlify rewrites it to the API function. Both keep auth cookies first-party and avoid browser CORS concerns.

### 5. Demo accounts

See [docs/operations/DEMO_ACCOUNTS.md](docs/operations/DEMO_ACCOUNTS.md). Quick reference:

| Role | Email | Password |
| --- | --- | --- |
| Owner | `owner@serein.example` | `Owner@12345!` |
| Manager | `manager@serein.example` | `Manager@12345!` |
| Receptionist | `reception@serein.example` | `Reception@12345!` |
| Staff (Narin) | `narin@serein.example` | `Staff@12345!` |
| Customer | `customer@serein.example` | `Customer@12345!` |

All data is synthetic. Never reuse these passwords outside the demo.

---

## Environment variables

| Variable | Purpose | Default / example |
| --- | --- | --- |
| `NODE_ENV` | Runtime mode | `development` |
| `API_PORT`, `API_PREFIX` | API port and global prefix | `3001`, `api/v1` |
| `WEB_ORIGIN` | CORS allow-list (comma-separated) | `http://localhost:3000` |
| `DATABASE_URL` | PostgreSQL connection string (TLS is enabled for `sslmode=require` / Neon hosts) | `postgresql://serein:serein_dev@localhost:5432/serein` |
| `TEST_DATABASE_URL` | Isolated database for API tests | `postgresql://serein:serein_dev@localhost:5432/serein_test` |
| `DB_POOL_MAX` | PostgreSQL pool size per process | `15` locally, `3` on Netlify |
| `REDIS_URL` | Optional Redis for cache + BullMQ; leave empty to disable both | `redis://localhost:6379` (hosted: empty) |
| `JWT_ACCESS_SECRET` | Access token signing secret (≥ 32 chars) | generate your own |
| `JWT_ACCESS_TTL_SECONDS` | Access token lifetime | `900` |
| `REFRESH_TOKEN_TTL_DAYS` | Refresh session lifetime | `7` |
| `COOKIE_SECURE`, `COOKIE_DOMAIN` | Cookie flags (set secure/domain behind HTTPS) | `false`, empty (hosted: `true`) |
| `APP_TIMEZONE` | Business timezone | `Asia/Bangkok` |
| `MAX_UPLOAD_BYTES` | Slip size limit (stored in PostgreSQL `bytea`; 4 MB fits serverless request limits) | `4194304` |
| `MAINTENANCE_SECRET` | Shared secret for `POST /api/v1/internal/maintenance`; empty disables the endpoint | random hex (hosted) |
| `PAYMENT_PROVIDER` | Only `sandbox` is implemented | `sandbox` |
| `SANDBOX_PROMPTPAY_ID` | Demo merchant id embedded in sandbox QR payloads | `0000000000000` |
| `ALLOW_SEED` | Explicit guard for seeding non-development DBs | `true` locally, `false` hosted |
| `ENABLE_JOBS` | Register BullMQ queue/worker (needs Redis) | `true` locally, `false` hosted |
| `NUXT_API_INTERNAL_URL` | Server-side API URL used by Nuxt SSR/proxy (local dev only) | `http://localhost:3001` |
| `NUXT_PUBLIC_SITE_URL` | Public site URL | `http://localhost:3000` / `https://serein-studio.netlify.app` |
| `NUXT_SPA` | Set `true` for the Netlify static SPA build (`nuxt generate`) | `true` in `netlify.toml` |
| `API_DOCS` | Enable Swagger UI inside the serverless bundle (disabled on Netlify) | `false` on Netlify |

Never commit `.env`; only `.env.example` is tracked. Frontend code only receives `NUXT_PUBLIC_*` values.

---

## Database migrations and seed commands

```bash
pnpm db:generate      # generate a new SQL migration from apps/api/src/db/schema.ts
pnpm db:migrate       # apply pending migrations (drizzle-orm migrator)
pnpm db:seed          # deterministic demo seed; no-op if already seeded
pnpm db:reset -- --yes  # destructive reset (dev/test only; requires explicit --yes)
```

Migrations live in `apps/api/drizzle/` (`0000_true_nightmare.sql`, a fresh PostgreSQL baseline). The schema uses UUID-style `varchar(36)` primary keys, `decimal(12,2)` money columns, `timestamptz(3)` UTC timestamps, `text` columns with TypeScript enum constraints for statuses, `jsonb` payloads, `bytea` for uploaded slips, composite indexes and unique constraints. The API never auto-syncs the schema; apply migrations explicitly (`pnpm db:migrate`, or against Neon by setting `DATABASE_URL`).

---

## Test commands

```bash
pnpm test             # turbo: shared units + web units + API integration + Playwright E2E
pnpm --filter @serein/shared test
pnpm --filter @serein/web test
pnpm --filter @serein/api test
pnpm test:e2e         # local Playwright (starts or reuses localhost API + web)
E2E_BASE_URL=https://serein-studio.netlify.app pnpm --filter @serein/e2e exec playwright test --config=playwright.remote.config.ts
pnpm lint
pnpm typecheck
pnpm build
pnpm build:netlify    # API + single-file function bundle + static SPA (used by Netlify)
node e2e/scripts/remote-smoke.mjs https://serein-studio.netlify.app   # read-only production smoke (13 checks)
node e2e/scripts/audit-live.mjs https://serein-studio.netlify.app     # full live audit (51 pages, links, headers, auth)
```

The API test suite creates/migrates/truncates/seeds the PostgreSQL database named by `TEST_DATABASE_URL` and uses Redis DB 1 when Redis is available. It runs sequentially with SWC-compiled decorator metadata. See [docs/testing/TEST_STRATEGY.md](docs/testing/TEST_STRATEGY.md), [docs/testing/TEST_RESULTS.md](docs/testing/TEST_RESULTS.md) and the detailed [live audit](docs/testing/LIVE_AUDIT.md).

**Latest verified results (final code, 15 December 2026)**

| Check | Result |
| --- | --- |
| `pnpm lint` | Passed — 6 turbo tasks |
| `pnpm typecheck` | Passed — 6 turbo tasks |
| `pnpm test -- --force` (local) | Passed — **47 tests**: shared 7, web 5, API 33, Playwright 2 |
| Production E2E against <https://serein-studio.netlify.app> | Passed — **2/2 full journeys** (booking + deposit + staff + admin; shopping + order + reports) |
| Production smoke (`e2e/scripts/remote-smoke.mjs`) | Passed — **13/13** public, admin, staff and customer views (including the customer orders list) |
| Live audit (`e2e/scripts/audit-live.mjs`) | Passed — **51 pages**, 48/48 checks, 64/64 internal links; one low-severity note (SPA soft 404); zero console/page/API errors; Netlify HUD badge absent |
| Dependency audit | `zod` upgraded to 4.6.6 (high advisory removed); 21 high / 14 moderate / 3 low remain in Nuxt/tar build tooling (documented in the live audit) |
| `pnpm build` | Passed — 4 builds (shared, types, api, web) |
| `pnpm build:netlify` + deploy | Passed — static SPA, API function and scheduled maintenance function live; `/api/v1/health/ready` reports database up, Redis disabled |
| Maintenance endpoint | `POST /api/v1/internal/maintenance` returned 200 with the configured secret and 401 without it |
| `docker compose config --quiet` | Valid (Docker images were not built or run on this host) |

---

## Deployment on Netlify

**Live site:** <https://serein-studio.netlify.app>

The free-plan "Powered by Netlify" HUD badge is turned off for this site (`built_with_badge_enabled=false`); a live browser check confirms no badge iframe, HUD script or branding text is injected.

Netlify does not provide MySQL or a persistent NestJS/Redis server on this account's plan, so the hosted build uses:

| Piece | Implementation |
| --- | --- |
| Web | Nuxt 3 built with `NUXT_SPA=true` (`nuxt generate`) and published as static files from `apps/web/.output/public`. Client-side routing falls back to `/index.html`. Auth state is refreshed client-side on load. |
| API | One Netlify Function (`api.cjs`) containing the compiled NestJS app wrapped with `serverless-http`. `/api/*` rewrites to it with the original URL path, so Nest routes such as `/api/v1/public/products` are unchanged. |
| Database | Neon PostgreSQL (free plan, pooled connection string, TLS verified by the driver), provisioned through the Vercel Marketplace and stored as the Netlify `DATABASE_URL` secret. Schema migrated with `pnpm db:migrate`; demo data loaded with `pg_dump`/`psql`. |
| Slips | Stored in PostgreSQL (`payments.slip_data`, `bytea`) and streamed through the authorised slip endpoint, so functions need no disk. Limit is 4 MB (Netlify's request payload cap). |
| Passwords | Argon2id via `hash-wasm` (WebAssembly), so there is no native `argon2` binary to ship in the function bundle. Existing node-argon2 hashes verify unchanged. |
| Housekeeping | `ENABLE_JOBS=false` and no Redis. A scheduled Netlify Function (`maintenance.mts`, every 5 minutes) calls `POST /api/v1/internal/maintenance` with the `x-maintenance-secret` header. It expires holds and unpaid appointments, sends 24-hour reminders and expires loyalty points. |
| Secrets | All production secrets are Netlify environment variables (functions/runtime scopes): `DATABASE_URL`, `JWT_ACCESS_SECRET`, `MAINTENANCE_SECRET`, `WEB_ORIGIN`, `COOKIE_SECURE=true`, `MAX_UPLOAD_BYTES=4194304`, `DB_POOL_MAX=3`, `ENABLE_JOBS=false`, `ALLOW_SEED=false`. Build-only values (`NODE_VERSION=22`, `NUXT_SPA=true`, `NUXT_PUBLIC_SITE_URL`) live in `netlify.toml`. |

**Redeploying from this machine**

```bash
# once: npx netlify-cli login
NETLIFY_SITE_ID=cc5b03ec-b816-49c8-a1a3-626ae4b2c784 pnpm deploy:netlify
```

`scripts/deploy-netlify.mjs` runs `pnpm build:netlify`, stages the SPA and the single-file function bundle outside the git repository (avoiding Netlify CLI's workspace picker), and deploys with the CLI login already stored on this machine. Pointing Netlify's Git integration at this repository also works: `netlify.toml` defines the build command, publish directory, functions directory, `/api/*` rewrite, SPA fallback and static headers.

**Production operations**

- Run migrations against Neon from a machine with the Neon URL: `DATABASE_URL='<neon-url>' pnpm --filter @serein/api exec tsx src/db/migrate.ts`.
- Health: `GET /api/v1/health` and `GET /api/v1/health/ready` (hosted readiness returns `database: up`, `redis: disabled`, HTTP 200).
- Swagger UI is disabled in the serverless bundle (`API_DOCS=false`) because interactive docs need static assets; local development and Docker keep `/api/docs`.
- Rotate secrets in the Netlify dashboard, then redeploy so functions pick up new values. Neon credentials live in the Vercel dashboard under the Neon integration resource `serein-db`.

Other deployment options:

- Build: `pnpm build`; start API with `node apps/api/dist/main.js` and web with `node apps/web/.output/server/index.mjs`.
- Dockerfiles (`infra/docker/Dockerfile.api`, `Dockerfile.web`) and a `full` Compose profile (PostgreSQL 18 + Redis + API + web) are provided:
  ```bash
  docker compose -f infra/docker/docker-compose.yml --profile full up -d --build
  docker compose -f infra/docker/docker-compose.yml --profile full run --rm api pnpm exec tsx src/db/seed.ts
  ```
- Any managed PostgreSQL (with TLS) + optional Redis works with the standalone API; reminders then run through BullMQ when `ENABLE_JOBS=true`.

Read [docs/operations/DEPLOYMENT.md](docs/operations/DEPLOYMENT.md) and [docs/operations/BACKUP_RESTORE.md](docs/operations/BACKUP_RESTORE.md) before deploying. This project has **not** been production-hardened; see limitations below.

---

## Documentation

- [System architecture](docs/architecture/SYSTEM_ARCHITECTURE.md)
- [Architecture decision records](docs/architecture/DECISION_RECORDS.md)
- [Database design](docs/database/DATABASE_DESIGN.md) and [ERD](docs/database/ERD.md)
- [API guide](docs/api/API_GUIDE.md)
- [Test strategy](docs/testing/TEST_STRATEGY.md), [test results](docs/testing/TEST_RESULTS.md) and [live audit](docs/testing/LIVE_AUDIT.md)
- [Security checklist](docs/security/SECURITY_CHECKLIST.md)
- [Deployment](docs/operations/DEPLOYMENT.md), [backup & restore](docs/operations/BACKUP_RESTORE.md), [demo accounts](docs/operations/DEMO_ACCOUNTS.md)
- [Product requirements](docs/product/REQUIREMENTS.md)

---

## Known limitations

- **Payments are sandbox-only.** No live gateway credentials are configured and no real funds can be captured or refunded. PromptPay QR payloads are demo strings, not EMVCo payloads. Staff approval changes application state only. The `PaymentProvider` interface is the integration point for a real PSP.
- **Notifications are in-app only.** Appointment reminders and status changes create notification records; no email/SMS provider is integrated. Reminders run via BullMQ when Redis and `ENABLE_JOBS=true` are present, or via the Netlify scheduled function every 5 minutes in the hosted demo.
- **Single-branch UI.** `business_id` and `branch_id` exist throughout the schema and services are scoped by business, but the interface manages one business and one branch.
- **Serverless hosting trade-offs.** The Netlify deployment is a static SPA (no SSR for crawlers; unknown routes return HTTP 200 with a client-rendered not-found page, a soft 404), the API runs as a Netlify Function with cold starts and a 6 MB request payload cap (4 MB slip limit), rate limits are in-memory per function instance, and there is no Redis cache or BullMQ worker. Scheduled maintenance runs at most every 5 minutes, so holds and unpaid appointments can expire up to a few minutes later than the local BullMQ schedule. The Neon free plan and Netlify free tier have usage and lifecycle limits; they are suitable for a demo and pilot, not for an SLA-backed launch.
- **Dependency advisories.** `zod` is patched (4.6.6). `pnpm audit --prod` still reports Nuxt 3.21.11 advisories fixed only in Nuxt 4.6.x and `tar` 7.5.24 advisories in the Nuxt build chain (`@vercel/nft > @mapbox/node-pre-gyp`). The hosted Netlify site ships static files and functions, not a Nitro server, so the Nuxt server-side advisories mainly affect local/Docker SSR mode; plan a Nuxt 4 upgrade and a `tar` override with regression testing.
- **No Content-Security-Policy.** Netlify static headers cover framing, MIME sniffing, referrer and permissions policies, and Helmet runs in the API, but no CSP is set.
- **Neon free-plan database.** The hosted database was provisioned through the Vercel Marketplace on the free plan. Review Neon's limits and backups, or move `DATABASE_URL` to a paid PostgreSQL instance before real customer data.
- **Session nuance.** Single-session logout clears cookies and revokes the refresh family; an already-issued access token remains valid until its short expiry unless the user uses "sign out everywhere" or changes their password, which revoke access tokens immediately.
- **No email verification or self-service password reset.** Password change is available inside the account; forgotten passwords require an administrator.
- **No tax/VAT engine, shipping-carrier integration, live tracking, POS terminal integration or gift cards.** Remaining treatment balances are shown as "due at studio" and treated as settled offline when a service is completed.
- **Service reschedule/cancel rules are deliberately simple:** upcoming states only; paid deposits are refunded manually via the Payments module in sandbox.
- **Docker images were not built in this session.** Compose configuration was validated; runtime verification used native Windows PostgreSQL 18.6, Neon (hosted PostgreSQL) and Memurai (Redis-compatible) because the Docker Desktop daemon on the build host was unstable. Dockerfiles are provided for PostgreSQL 18 and follow the verified pnpm build.
- **GitHub Actions has not run on GitHub.** The workflow was updated for PostgreSQL 18 and the Netlify build, but this repository has no remote and the workflow was not executed on GitHub from this environment.
- **Synthetic content.** Testimonials and all customer/staff identities are fictional demo data; replace them and the policies page before public use.
- **English-only UI copy.** Thai web fonts are bundled and the font stack supports Thai text, but no Thai localization strings are included.

Remaining work before a real commercial launch is listed in [docs/product/REQUIREMENTS.md](docs/product/REQUIREMENTS.md#remaining-work-before-commercial-launch).
