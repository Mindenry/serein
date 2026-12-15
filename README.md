# SEREIN — Beauty & Wellness Commerce and Booking Platform

SEREIN is a full-stack, single-branch beauty and wellness business platform: a public editorial storefront, an online shop with inventory and coupons, an appointment booking engine with concurrency-safe holds, a reviewable (sandbox) payment and refund flow, customer accounts with membership points and rewards, a staff studio portal, and an operational admin dashboard with reporting.

The visual direction is **quiet luxury / modern editorial**: warm paper background, forest green, sage and bronze, Instrument Serif headlines, IBM Plex Sans with IBM Plex Sans Thai fallback. The public site and the back-office share one brand but use different layouts built for their jobs.

> **Demonstration build.** Payments use a clearly labelled `DEMO / SANDBOX` provider and never move real money. All customers, orders, reviews and staff records in the seed are synthetic. Do not enter real payment slips or personal data.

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
- Overlap protection uses an InnoDB transaction, a `FOR UPDATE` lock on the staff row and `READ COMMITTED` revalidation. Two simultaneous requests for the same practitioner and time produce exactly one `201` and one `409` (covered by an automated test).
- Holds are consumed when an appointment is created; unconsumed holds expire after 10 minutes. Pending-payment appointments expire after their payment window unless a slip is awaiting staff review.
- Customers can reschedule (server-revalidated) and cancel; staff and receptionists can reschedule/cancel, check in, start and complete services, or record a no-show from the admin workspace.

### Payments, refunds and deposits
- Provider abstraction (`PaymentProvider`) with a single `sandbox` implementation clearly labelled `DEMO / SANDBOX` in the UI, API, QR payload and audit logs.
- Methods: PromptPay QR (sandbox payload rendered as a QR image — not payable by a banking app), bank transfer (demo instructions), sandbox card.
- Payment records, references, transfer references (unique), deposit vs. balance purpose, slip upload (PNG/JPEG/WebP/PDF verified by magic bytes, max 5 MB), customer submission, staff approval/rejection, resubmission after rejection and duplicate-reference protection.
- Approving a payment is the **only** way an order becomes `PAID` or a pending-payment appointment becomes `CONFIRMED`; staff cannot approve an unsubmitted payment.
- Partial and full sandbox refunds with over-refund guards; full refunds mark orders refunded, reverse loyalty points, cancel upcoming appointments and write `REFUNDED` / `PARTIALLY_REFUNDED` states. Every transition is recorded in `payment_audit_logs`.
- Slips are private: readable only by the owning customer and authorised staff.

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
- Argon2id password hashing; short-lived access JWT (15 min default) and rotating refresh tokens (7 days) hashed at rest, with reuse detection that revokes the token family.
- Access cookies are `httpOnly`, `SameSite=Lax`, configurable `Secure`; refresh cookie is scoped to `/api/v1/auth`; CSRF uses double-submit (`serein_csrf` cookie + `X-CSRF-Token`) for cookie-authenticated mutations.
- Password change and "sign out everywhere" invalidate outstanding access tokens immediately (`sessionInvalidBefore`), as well as refresh tokens.
- Role- and permission-based guards run on the backend for every protected route; the UI also hides unavailable actions.
- Zod validation, rate limiting, Helmet headers, CORS allow-list, structured JSON logs, global exception filter, audit logs for sensitive operations.
- MySQL 8.4 with Drizzle migrations; Redis 7.4 for cache (public business info) and BullMQ maintenance jobs (hold cleanup, appointment expiry, reminders, loyalty expiry).

---

## Technology stack

| Layer | Choice |
| --- | --- |
| Monorepo | pnpm workspaces + Turborepo |
| Web | Nuxt 3 (3.21) / Vue 3 / TypeScript, hand-built CSS design system, self-hosted Fontsource fonts (Instrument Serif, IBM Plex Sans, IBM Plex Sans Thai) |
| API | NestJS 11 / TypeScript (CommonJS build), Swagger/OpenAPI at `/api/docs` |
| Database | MySQL 8.4, Drizzle ORM + drizzle-kit SQL migrations (`decimal(12,2)` money, UTC datetimes) |
| Cache / jobs | Redis + ioredis, BullMQ repeatable jobs |
| Auth | Custom email/password, Argon2id, `@nestjs/jwt`, rotating refresh sessions, CSRF double submit |
| Validation | Zod schemas shared by API pipes and frontend forms |
| Tests | Vitest + Supertest (API integration with SWC decorator metadata), Vitest (shared/web units), Playwright (E2E) |
| Infra | Dockerfiles, Docker Compose, GitHub Actions |

---

## Architecture at a glance

```
apps/web (Nuxt 3 SSR)
  ├─ pages/            public, account, admin, staff
  ├─ components/       design-system + admin primitives
  ├─ composables/      useApi, useAuth, useCart, useFormat, useToast, useConfirm
  ├─ plugins/auth.ts   SSR session bootstrap + refresh-cookie forwarding
  └─ server/api/[...path].ts   same-origin proxy → NestJS
                │
apps/api (NestJS modular monolith)
  ├─ common/           guards (throttle → CSRF → auth → roles → permissions), filters, cache, logger
  ├─ db/               schema, migrations, seed, reset
  └─ modules/          auth, catalog, inventory, promotions, payments, orders,
                       booking, staff, customers, membership, settings, reports,
                       notifications, audit, health, jobs
                │
MySQL 8.4 (source of truth)     Redis (cache, BullMQ)
```

Shared packages: `@serein/shared` (permissions, statuses, money/coupon/time helpers, Zod schemas), `@serein/types` (view-model/DTO types), `@serein/config` (ESLint/TS config).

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
e2e/                   Playwright journeys, fixtures, screenshot script
infra/docker/          Dockerfiles, Docker Compose, MySQL init script
docs/                  architecture, database, api, testing, security, operations, product, screenshots
.github/workflows/     CI pipeline
```

---

## Local setup

### Prerequisites

- Node.js ≥ 22, pnpm 10
- MySQL 8.4 and Redis 7 (either Docker Compose or native services)
- Playwright Chromium for E2E (`pnpm --filter @serein/e2e exec playwright install chromium`)

### 1. Start infrastructure

**Option A — Docker Compose (recommended for a clean machine):**

```bash
docker compose -f infra/docker/docker-compose.yml up -d
```

MySQL listens on `localhost:3306` (`serein` / `serein_dev`, root password `serein_root_dev`), Redis on `localhost:6379`. The init script creates `serein` and `serein_test`.

**Option B — native services:** run MySQL 8.4 on `3306` and Redis on `6379`, then:

```sql
CREATE DATABASE serein CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci;
CREATE DATABASE serein_test CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci;
CREATE USER 'serein'@'%' IDENTIFIED BY 'serein_dev';
GRANT ALL PRIVILEGES ON serein.* TO 'serein'@'%';
GRANT ALL PRIVILEGES ON serein_test.* TO 'serein'@'%';
```

### 2. Configure environment

```bash
cp .env.example .env
```

Generate a real `JWT_ACCESS_SECRET` for anything beyond local use (`openssl rand -hex 48`). Default values match Docker Compose/native ports above.

### 3. Install, migrate, seed

```bash
pnpm install
pnpm db:migrate
pnpm db:seed
```

`db:seed` refuses to overwrite an existing database. To rebuild demo data explicitly:

```bash
pnpm db:reset -- --yes     # drops and recreates the DATABASE_URL database
pnpm db:migrate
pnpm db:seed
```

Seeding is restricted to development/demo environments (`ALLOW_SEED=true` or non-production) and is deterministic (fixed IDs, relative dates).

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

Browser requests go to the same-origin Nuxt server route `/api/**`, which proxies to the API using `NUXT_API_INTERNAL_URL`. This keeps auth cookies first-party and removes browser CORS concerns.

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
| `DATABASE_URL` | MySQL connection string | `mysql://serein:serein_dev@localhost:3306/serein` |
| `TEST_DATABASE_URL` | Isolated database for API tests | `…/serein_test` |
| `REDIS_URL` | Redis for cache + BullMQ | `redis://localhost:6379` |
| `JWT_ACCESS_SECRET` | Access token signing secret (≥ 32 chars) | generate your own |
| `JWT_ACCESS_TTL_SECONDS` | Access token lifetime | `900` |
| `REFRESH_TOKEN_TTL_DAYS` | Refresh session lifetime | `7` |
| `COOKIE_SECURE`, `COOKIE_DOMAIN` | Cookie flags (set secure/domain behind HTTPS) | `false`, empty |
| `APP_TIMEZONE` | Business timezone | `Asia/Bangkok` |
| `UPLOAD_DIR`, `MAX_UPLOAD_BYTES` | Slip storage directory and size limit | `uploads`, `5242880` |
| `PAYMENT_PROVIDER` | Only `sandbox` is implemented | `sandbox` |
| `SANDBOX_PROMPTPAY_ID` | Demo merchant id embedded in sandbox QR payloads | `0000000000000` |
| `ALLOW_SEED` | Explicit guard for seeding non-development DBs | `true` locally |
| `ENABLE_JOBS` | Enable BullMQ repeatable maintenance jobs | `true` |
| `NUXT_API_INTERNAL_URL` | Server-side API URL used by Nuxt SSR/proxy | `http://localhost:3001` |
| `NUXT_PUBLIC_SITE_URL` | Public site URL | `http://localhost:3000` |

Never commit `.env`; only `.env.example` is tracked. Frontend code only receives `NUXT_PUBLIC_*` values.

---

## Database migrations and seed commands

```bash
pnpm db:generate      # generate a new SQL migration from apps/api/src/db/schema.ts
pnpm db:migrate       # apply pending migrations (drizzle-orm migrator)
pnpm db:seed          # deterministic demo seed; no-op if already seeded
pnpm db:reset -- --yes  # destructive reset (dev/test only; requires explicit --yes)
```

Migrations live in `apps/api/drizzle/`. The schema uses UUID-style `char(36)` primary keys, `decimal(12,2)` money columns, UTC `datetime(3)` timestamps, MySQL enums for constrained statuses, composite indexes and unique constraints. The production server never auto-syncs the schema.

---

## Test commands

```bash
pnpm test             # turbo: shared units + web units + API integration + Playwright E2E
pnpm --filter @serein/shared test
pnpm --filter @serein/web test
pnpm --filter @serein/api test
pnpm test:e2e         # Playwright only (reuses running servers or starts them)
pnpm lint
pnpm typecheck
pnpm build
```

The API test suite creates/migrates/truncates/seeds the database named by `TEST_DATABASE_URL` and uses Redis DB 1. It runs sequentially with SWC-compiled decorator metadata. See [docs/testing/TEST_STRATEGY.md](docs/testing/TEST_STRATEGY.md) and [docs/testing/TEST_RESULTS.md](docs/testing/TEST_RESULTS.md).

**Latest verified results in this environment**

| Check | Result |
| --- | --- |
| `pnpm lint` | Passed — 6 turbo tasks (shared, types, api, web and dependency builds) |
| `pnpm typecheck` | Passed — 6 turbo tasks |
| `pnpm test` (unit + integration + E2E) | Passed — 46 tests: shared 7, web 5, API 32, Playwright 2 |
| `pnpm build` | Passed — 4 builds (shared, types, api, web); Nuxt nitro output 3.71 MB (866 kB gzip) |

---

## Deployment

- Build: `pnpm build`; start API with `node apps/api/dist/main.js` and web with `node apps/web/.output/server/index.mjs`.
- Dockerfiles (`infra/docker/Dockerfile.api`, `Dockerfile.web`) and a `full` Compose profile are provided:
  ```bash
  docker compose -f infra/docker/docker-compose.yml --profile full up -d --build
  docker compose -f infra/docker/docker-compose.yml --profile full run --rm api pnpm exec tsx src/db/seed.ts
  ```
- Practical hosting: one API instance + one Nuxt SSR instance + managed MySQL 8.4 + managed Redis 7.4 behind a TLS reverse proxy; set `COOKIE_SECURE=true`, a strong `JWT_ACCESS_SECRET`, and a real `WEB_ORIGIN`. Persist `UPLOAD_DIR` (or replace local slip storage with object storage).
- Read [docs/operations/DEPLOYMENT.md](docs/operations/DEPLOYMENT.md) and [docs/operations/BACKUP_RESTORE.md](docs/operations/BACKUP_RESTORE.md) before deploying. This project has **not** been production-hardened; see limitations below.

---

## Documentation

- [System architecture](docs/architecture/SYSTEM_ARCHITECTURE.md)
- [Architecture decision records](docs/architecture/DECISION_RECORDS.md)
- [Database design](docs/database/DATABASE_DESIGN.md) and [ERD](docs/database/ERD.md)
- [API guide](docs/api/API_GUIDE.md)
- [Test strategy](docs/testing/TEST_STRATEGY.md) and [test results](docs/testing/TEST_RESULTS.md)
- [Security checklist](docs/security/SECURITY_CHECKLIST.md)
- [Deployment](docs/operations/DEPLOYMENT.md), [backup & restore](docs/operations/BACKUP_RESTORE.md), [demo accounts](docs/operations/DEMO_ACCOUNTS.md)
- [Product requirements](docs/product/REQUIREMENTS.md)

---

## Known limitations

- **Payments are sandbox-only.** No live gateway credentials are configured and no real funds can be captured or refunded. PromptPay QR payloads are demo strings, not EMVCo payloads. Staff approval changes application state only. The `PaymentProvider` interface is the integration point for a real PSP.
- **Notifications are in-app only.** Appointment reminders and status changes create notification records; no email/SMS provider is integrated. The reminder job runs only when Redis and `ENABLE_JOBS=true` are available.
- **Single-branch UI.** `business_id` and `branch_id` exist throughout the schema and services are scoped by business, but the interface manages one business and one branch.
- **Single API instance assumptions.** Rate limiting uses in-memory Throttler storage; slip files are stored on local disk; BullMQ maintenance workers run in the API process. Horizontal scaling needs shared rate-limit storage, shared/object storage for slips, and worker separation.
- **Session nuance.** Single-session logout clears cookies and revokes the refresh family; an already-issued access token remains valid until its short expiry unless the user uses "sign out everywhere" or changes their password, which revoke access tokens immediately.
- **No email verification or self-service password reset.** Password change is available inside the account; forgotten passwords require an administrator.
- **No tax/VAT engine, shipping-carrier integration, live tracking, POS terminal integration or gift cards.** Remaining treatment balances are shown as "due at studio" and treated as settled offline when a service is completed.
- **Service reschedule/cancel rules are deliberately simple:** upcoming states only; paid deposits are refunded manually via the Payments module in sandbox.
- **Docker images were not built in this session.** Compose configuration was validated; runtime verification used native Windows MySQL 8.4.13 and Memurai (Redis-compatible) because the Docker Desktop daemon on the build host was unstable. Dockerfiles are provided and follow the verified pnpm build.
- **Synthetic content.** Testimonials and all customer/staff identities are fictional demo data; replace them and the policies page before public use.
- **English-only UI copy.** Thai web fonts are bundled and the font stack supports Thai text, but no Thai localization strings are included.

Remaining work before a real commercial launch is listed in [docs/product/REQUIREMENTS.md](docs/product/REQUIREMENTS.md#remaining-work-before-commercial-launch).
