# SEREIN

[![CI](https://github.com/Mindenry/serein/actions/workflows/ci.yml/badge.svg)](https://github.com/Mindenry/serein/actions/workflows/ci.yml) [![Live demo](https://img.shields.io/badge/live-serein--studio.netlify.app-294C3D)](https://serein-studio.netlify.app)

SEREIN is a working demo of a booking and online shop for a small beauty and wellness studio. Customers can browse treatments and products, book a time with a practitioner, upload a deposit slip, order for pickup or delivery, and keep track of points, rewards and past visits. Practitioners get a rota and their own appointments; reception, managers and owners get the calendar, payments, orders, stock, promotions and reports.

All people, orders, appointments, reviews and slips in the seed are made up. Payments go through a sandbox provider marked `DEMO / SANDBOX`, so no real money moves. Do not upload real slips or personal data.

Live demo: <https://serein-studio.netlify.app>

| Role | Email | Password |
| --- | --- | --- |
| Owner | `owner@serein.example` | `Owner@12345!` |
| Manager | `manager@serein.example` | `Manager@12345!` |
| Receptionist | `reception@serein.example` | `Reception@12345!` |
| Practitioner (Narin) | `narin@serein.example` | `Staff@12345!` |
| Customer | `customer@serein.example` | `Customer@12345!` |

More accounts and seed details are in [docs/operations/DEMO_ACCOUNTS.md](docs/operations/DEMO_ACCOUNTS.md).

## Screenshots

| Storefront | Booking wizard |
| --- | --- |
| ![Homepage](docs/screenshots/home.png) | ![Booking](docs/screenshots/booking-step1.png) |
| Admin dashboard | Staff portal |
| ![Admin dashboard](docs/screenshots/admin-dashboard.png) | ![Staff portal](docs/screenshots/staff-portal.png) |

The rest are in [`docs/screenshots/`](docs/screenshots), including payments, inventory, reports, account pages and a 390 px mobile view.

## What it does

Storefront and shop: pages for treatments, shop, product and service details, promotions, locations, contact and policies. Search, categories, sorting, stock and variants are backed by the database. The cart stays in `localStorage`, and the API reprices every line for quotes, checkout and coupons; the browser never sends prices.

Booking: treatment, practitioner (or any available), date and time, review, a 10 minute hold, then confirm. Availability is worked out on the server from weekly rotas, breaks, approved leave, existing appointments, per-service buffers, active holds and duration. Each writer locks the relevant staff row with `SELECT ... FOR UPDATE` and rechecks availability under `READ COMMITTED`, so two requests for the same slot give one `201` and one `409`. There is a test that fires both at once.

Payments and deposits: one `PaymentProvider` interface and a single sandbox implementation. Methods are sandbox PromptPay QR, bank transfer and card. Customers submit a slip (PNG, JPEG, WebP or PDF, checked by magic bytes, max 4 MB) and staff approve or reject it. Approval is the only thing that marks an order paid or confirms a pending-payment appointment. Partial and full refunds are recorded with an audit trail; a full refund also cancels upcoming appointments and reverses points.

Slips are stored in PostgreSQL as `bytea` and served through an authorised endpoint. That keeps the API stateless, which the serverless deployment needs.

Accounts and loyalty: registration, login, logout everywhere, password change, addresses, notifications and history. Members earn points on completed orders and services, move through Member, Silver and Gold tiers, and redeem rewards for single-use coupons. Points are not given for unpaid, cancelled or refunded orders. Upcoming appointments can be added to a phone or desktop calendar as an `.ics` file from the appointment page.

Staff and admin: practitioner profiles, services, weekly hours, breaks and leave requests. The staff portal at `/staff` only shows that practitioner's own work. The admin side covers the dashboard, week calendar, appointments, orders, customers, catalogue, inventory movements, suppliers, payments, promotions, rewards, reports, settings, testimonials, the contact inbox and audit logs. Reports cover revenue, product sales, service sales, staff performance, appointments, customers and inventory, with CSV export. Net revenue is captured payments approved in range minus completed refunds in range; completed service value is shown separately because most treatment balances are paid at the studio.

Platform: six roles with a permission matrix enforced by API guards, Zod validation shared by API and web, Argon2id passwords, short-lived access tokens in httpOnly cookies, rotating refresh tokens with reuse detection, double-submit CSRF protection and rate limiting. The audit log records sign-ins and sensitive changes.

## Stack

| Part | Choice |
| --- | --- |
| Monorepo | pnpm workspaces and Turborepo |
| Web | Nuxt 4.7, Vue 3 and TypeScript; hand-written CSS with the Nocturne Botanica design layer; self-hosted Instrument Serif, IBM Plex Sans, IBM Plex Mono and IBM Plex Sans Thai |
| API | NestJS 11 and TypeScript, Swagger at `/api/docs` on local and Docker builds |
| Database | PostgreSQL 18 with Drizzle SQL migrations (`decimal(12,2)`, `timestamptz`, `jsonb`, `bytea`) |
| Cache and jobs | Optional Redis 7 with ioredis and BullMQ. On Netlify, a scheduled function calls the maintenance endpoint instead |
| Auth | Argon2id through `hash-wasm` (WebAssembly), `@nestjs/jwt`, refresh sessions and CSRF double submit |
| Validation | Zod 4 schemas shared by the API and web forms |
| Tests | Vitest and Supertest for unit and API integration tests, Playwright for local and deployed end-to-end tests |

The first version was built on MySQL 8.4. Netlify could not host MySQL on the available plan, so the database moved to PostgreSQL 18 before the hosted launch. Column types and transaction rules were kept the same; [ADR-015](docs/architecture/DECISION_RECORDS.md) has the details.

## Repository layout

```
apps/api          NestJS API, Drizzle schema and migrations, seed, tests
apps/web          Nuxt storefront, account area, admin and staff portal
packages/shared   Permissions, statuses, money helpers, Zod schemas
packages/types    Shared TypeScript view types
packages/config   Shared ESLint and TypeScript config
e2e               Playwright journeys, remote smoke, live audit, screenshots
netlify           Source for the scheduled maintenance function
scripts           Netlify function bundling and deploy script
infra/docker      Dockerfiles, Compose stack and PostgreSQL init
docs              Architecture, database, API, testing, security, operations, product docs
netlify.toml      Netlify build, functions, redirects and headers
```

The NestJS app is created in `apps/api/src/bootstrap.ts`. `main.ts` starts it as a normal server; `serverless.ts` wraps the same app with `serverless-http` for Netlify Functions.

More detail on modules, locks and state machines is in [docs/architecture/SYSTEM_ARCHITECTURE.md](docs/architecture/SYSTEM_ARCHITECTURE.md).

## Running locally

You need Node 22 or newer, pnpm 10 and PostgreSQL 18. Redis 7 is optional: without it, leave `REDIS_URL` empty and set `ENABLE_JOBS=false`.

I ran this on Windows with a native PostgreSQL 18.6 instance on `localhost:5432` (role `serein`, password `serein_dev`) and Memurai on `localhost:6379`. Docker Desktop was unreliable on that machine, so the Compose files are included but were not used for verification.

Start PostgreSQL and Redis with Compose, or create the local role and databases yourself:

```bash
docker compose -f infra/docker/docker-compose.yml up -d
```

```sql
CREATE ROLE serein LOGIN PASSWORD 'serein_dev' CREATEDB;
CREATE DATABASE serein OWNER serein;
CREATE DATABASE serein_test OWNER serein;
```

Then set up the app:

```bash
cp .env.example .env
pnpm install
pnpm db:migrate
pnpm db:seed
pnpm dev
```

That puts the web app at <http://localhost:3000> and the API at <http://localhost:3001>. Swagger is at <http://localhost:3000/api/docs>. Leave `JWT_ACCESS_SECRET` in `.env.example` only for local play; generate a real one with `openssl rand -hex 48` before exposing an instance.

Two useful scripts for demo data:

```bash
pnpm db:reset -- --yes   # drops and recreates the database in DATABASE_URL
pnpm db:migrate
pnpm db:seed
```

`db:seed` does nothing if the database already has data. Seeding is refused in production unless `ALLOW_SEED=true`. The seed is deterministic: fixed IDs and dates relative to the day it runs.

On the hosted Neon database I loaded the seed by restoring a `pg_dump` from a locally seeded database. The seed script opens one transaction and sends many small inserts, which is slow over a long link. Both paths end with the same data.

The full environment variable list is in [docs/operations/DEPLOYMENT.md](docs/operations/DEPLOYMENT.md). Only `.env.example` and `.env.test.example` are tracked.

## Tests

```bash
pnpm test                  # shared, web, API integration and local Playwright
pnpm lint
pnpm typecheck
pnpm build
pnpm test:e2e             # local Playwright only
```

The API tests run against a separate database named by `TEST_DATABASE_URL`. Global setup applies migrations, truncates all tables and runs the seed. The suite runs in one process because the tests share that seeded database.

Checks against the deployed site:

```bash
E2E_BASE_URL=https://serein-studio.netlify.app pnpm --filter @serein/e2e exec playwright test --config=playwright.remote.config.ts
node e2e/scripts/remote-smoke.mjs https://serein-studio.netlify.app
node e2e/scripts/audit-live.mjs https://serein-studio.netlify.app
node e2e/scripts/axe-audit.mjs https://serein-studio.netlify.app
```

Results from the last local run on 18 December 2026:

| Check | Result |
| --- | --- |
| `pnpm lint` | passed, 6 tasks |
| `pnpm typecheck` | passed, 6 tasks |
| `pnpm test` | 75 passed: shared 7, web 5, API 57, Playwright 6 |
| `pnpm build` | passed, 4 builds |
| axe-core scan (local server) | 26 pages, 0 WCAG A/AA violations |
| `pnpm audit --prod` | 0 vulnerabilities |
| `docker compose config` | valid; Docker images build in CI |

The deployed Netlify demo (<https://serein-studio.netlify.app>) was last audited on 18 December 2026 after the auth-recovery deploy (`6b25591ee42a33d44dfba177`): remote smoke 13 of 13 checks passed, live audit 51 pages, 48 checks and 64 links passed (one low note for the SPA soft 404), the axe scan reported 26 pages with 0 WCAG A/AA violations, and the deployed command-palette spec plus an auth-recovery probe (forgot, reset and verify pages with generic responses) passed. The two mutating customer journeys were last run against the deployed site on 15 December 2026 (2 of 2 passed).

The audit script and the report behind those numbers are described in [docs/testing/LIVE_AUDIT.md](docs/testing/LIVE_AUDIT.md). Test strategy and history are in [docs/testing/TEST_STRATEGY.md](docs/testing/TEST_STRATEGY.md) and [docs/testing/TEST_RESULTS.md](docs/testing/TEST_RESULTS.md).

GitHub Actions runs two jobs: `verify` (lint, typecheck, build, Netlify bundle, tests and E2E against PostgreSQL 18 and Redis service containers) and `docker` (builds the API and web images). Actions run on Node 24 runtimes (`actions/checkout@v7`, `actions/setup-node@v7`, `pnpm/action-setup@v6`, `actions/upload-artifact@v7`). The workflow is in `.github/workflows/ci.yml`; every push to `main` runs both jobs.

## Netlify deployment

The live site runs at <https://serein-studio.netlify.app>. It is set up as follows:

- Web: Nuxt is built with `NUXT_SPA=true` (`nuxt generate`) and published from `apps/web/.output/public` as static files. Unknown routes fall back to `index.html`, with the not-found page rendered in the browser.
- API: one Netlify Function, `api`, contains the compiled NestJS app wrapped in `serverless-http`. `netlify.toml` rewrites `/api/*` to it and keeps the original path, so the normal `/api/v1/...` routes work.
- Database: Neon PostgreSQL on the free plan, pooled connection with TLS. It was provisioned through the Vercel Marketplace and the connection string is stored as the Netlify `DATABASE_URL` secret.
- Scheduled work: `ENABLE_JOBS=false` and no Redis. A second function, `maintenance`, runs every five minutes and calls `POST /api/v1/internal/maintenance` with `x-maintenance-secret`. It expires stale holds, expires unpaid appointments, sends 24 hour reminders and expires loyalty points.
- Passwords: Argon2id through `hash-wasm`, so the function bundle has no native module.
- Netlify's free tier adds a "Powered by Netlify" HUD iframe and script. I turned it off with the site setting `built_with_badge_enabled=false`; the live audit checks that no badge iframe, HUD script or branding text is present.
- Static responses send a Content-Security-Policy, framing and MIME sniffing headers. The shell also carries Open Graph and Twitter card tags with a 1200x630 `og-image.jpg`, so shared links show a proper preview.

To deploy from a machine that has run `npx netlify-cli login`:

```bash
NETLIFY_SITE_ID=cc5b03ec-b816-49c8-a1a3-626ae4b2c784 pnpm deploy:netlify
```

`scripts/deploy-netlify.mjs` builds the SPA, bundles the API function with esbuild (replacing optional NestJS peer packages it never calls with small stubs), stages the output in a temp directory and runs `netlify deploy --prod --no-build`. Staging outside the git checkout avoids Netlify CLI treating the parent repository as the site root and hitting its monorepo workspace picker.

Production secrets live in the Netlify site environment variables, not in this repository: `DATABASE_URL`, `JWT_ACCESS_SECRET`, `MAINTENANCE_SECRET`, `WEB_ORIGIN`, `API_PREFIX`, `COOKIE_SECURE`, `APP_TIMEZONE`, `MAX_UPLOAD_BYTES`, `DB_POOL_MAX`, `ENABLE_JOBS`, `ALLOW_SEED`, `PAYMENT_PROVIDER`, `SANDBOX_PROMPTPAY_ID`, `API_DOCS` and `AWS_LAMBDA_JS_RUNTIME`. Build-only settings are in `netlify.toml`.

Other ways to run it are covered in [docs/operations/DEPLOYMENT.md](docs/operations/DEPLOYMENT.md): Docker Compose with PostgreSQL, Redis, API and web, or standalone processes behind a reverse proxy. Backups and restores are in [docs/operations/BACKUP_RESTORE.md](docs/operations/BACKUP_RESTORE.md).

## Known gaps

- Payments are sandbox only. There is no real gateway, webhook signature verification or settlement reconciliation.
- Notifications are in-app only; there are no booking or order emails, no SMS and no MFA. Password reset and email verification work through single-use links: when `RESEND_API_KEY` and `MAIL_FROM` are set the link is emailed through Resend, otherwise the app runs in demo mode and shows the link in the labelled UI.
- The hosted site is a static SPA. Crawlers that do not run JavaScript see the shell and generic meta tags, and unknown paths return HTTP 200 with a client-rendered not-found page. `robots.txt` and a 48 URL `sitemap.xml` are served correctly.
- Serverless limits apply: cold starts, a 6 MB function payload (the slip limit is 4 MB), in-memory rate limits per instance, no Redis cache, and maintenance that can run up to five minutes late.
- The schema has `business_id` and `branch_id`, but the UI manages one branch. The interface is English only; Thai fonts are bundled.
- There is no VAT engine, shipping carrier integration, POS integration or gift cards. Remaining treatment balances are marked settled offline when a service is completed.
- The hosted database and hosting both use free tiers with manual backup dumps (last restore rehearsal 18 December 2026, see `docs/operations/BACKUP_RESTORE.md`). Docker images build in CI but were not run as containers on this machine. Accessibility has an automated axe scan (0 WCAG A/AA violations across 26 pages) but no manual screen-reader pass. A single read-only load test passed 200/200; there is no sustained soak test or performance budget.

[docs/product/REQUIREMENTS.md](docs/product/REQUIREMENTS.md#remaining-work-before-commercial-launch) lists the work needed before taking real bookings and money.

## Docs

- [Architecture](docs/architecture/SYSTEM_ARCHITECTURE.md) and [decision records](docs/architecture/DECISION_RECORDS.md)
- [Database design](docs/database/DATABASE_DESIGN.md) and [ERD](docs/database/ERD.md)
- [API guide](docs/api/API_GUIDE.md)
- [Test strategy](docs/testing/TEST_STRATEGY.md), [test results](docs/testing/TEST_RESULTS.md) and [live audit](docs/testing/LIVE_AUDIT.md)
- [Security checklist](docs/security/SECURITY_CHECKLIST.md)
- [Deployment](docs/operations/DEPLOYMENT.md), [backup and restore](docs/operations/BACKUP_RESTORE.md) and [demo accounts](docs/operations/DEMO_ACCOUNTS.md)
- [Product requirements](docs/product/REQUIREMENTS.md)
- [Product truth](apps/web/PRODUCT.md) and [design system](apps/web/DESIGN.md) (Nocturne Botanica tokens, component rules and guardrails)
