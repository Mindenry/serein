# Test Strategy

## Goals

1. Prove the critical business invariants against a **real PostgreSQL 18 database** (and Redis when available for cache/jobs) — not mocks.
2. Demonstrate booking concurrency safety with simultaneous requests.
3. Exercise every major user journey in a real browser for both commerce and booking.
4. Keep the suite fast and repeatable from a clean, deterministic seed.

## Test pyramid

| Layer | Tool | Location | What it covers |
| --- | --- | --- | --- |
| Unit | Vitest | `packages/shared/test/money.test.ts` | Integer money parsing/formatting, float-drift rejection, percentage/fixed coupon calculations and caps, scope eligibility, time parsing and overlap. |
| Unit | Vitest | `apps/web/test/format.spec.ts` | Bangkok date arithmetic (month/year boundaries), weekday mapping, admin local datetime → UTC, display formatting, status labels/tones. |
| Integration | Vitest + Supertest + SWC | `apps/api/test/*.spec.ts` | Full NestJS app (guards, pipes, Zod validation, CSRF, DTO mapping) against PostgreSQL 18 (plus Redis DB 1 when running): auth/session, booking, payments, commerce, admin/RBAC/reports/rate limiting, maintenance endpoint. |
| End-to-end | Playwright (Chromium) | `e2e/tests/customer-journeys.spec.ts` | Real UI journeys across customer, receptionist, owner and staff contexts, including file upload, admin drawers/modals, staff status changes, reports UI and CSV download. |
| Static | ESLint 9 flat config, `tsc --noEmit`, `nuxt typecheck` | workspace | Type safety, unused code, Vue template lint, Nuxt auto-import awareness. |
| Build | Turborepo + tsup + tsc + `nuxt build` | workspace | All production bundles build. |
| Health smoke | screenshot script + deployed smoke | `e2e/scripts/screenshots.mjs`, `e2e/scripts/remote-smoke.mjs` | Every public/account/admin/staff page renders as an authenticated or guest user; screenshots are captured into `docs/screenshots`; the remote smoke checks the deployed Netlify site read-only. |
| Deployed E2E | Playwright | `e2e/tests/customer-journeys.spec.ts` + `e2e/playwright.remote.config.ts` | The same two journeys against `https://serein-studio.netlify.app` (no local web servers), covering the Netlify Function, Neon, slip upload/download and SPA routing. |
| Accessibility | axe-core + Playwright | `e2e/scripts/axe-audit.mjs` | Automated WCAG 2.0/2.1/2.2 A and AA rule scan of 22 public, account, admin, staff and mobile views (0 violations on the final deploy). |

## API integration environment

- **Database:** `TEST_DATABASE_URL` (defaults to `postgresql://serein:serein_dev@localhost:5432/serein_test`). `test/global-setup.ts` runs pending PostgreSQL migrations, empties all 39 data tables with `TRUNCATE ... RESTART IDENTITY CASCADE`, and executes the deterministic seed against the test database. The development database is never touched by API tests.
- **Redis:** `REDIS_URL` with database index forced to `/1`, isolating test cache keys from development cache. The API also works without Redis (`REDIS_URL=`), as on Netlify.
- **Jobs:** `ENABLE_JOBS=false` in tests, so BullMQ is not registered. Expiry is tested deterministically by moving timestamps into the past and invoking the service (e.g. `BookingService.cleanupExpiredHolds`, appointment `POST /appointments` against an expired hold). The HTTP maintenance endpoint is tested separately with and without `MAINTENANCE_SECRET`.
- **Uploads:** payment slips are stored in `payments.slip_data` (`bytea`); no uploads directory is needed. Tests upload PNG bytes and invalid content through the real multipart endpoint.
- **NestJS metadata:** Vitest uses `unplugin-swc` with `legacyDecorator` and `decoratorMetadata` because esbuild does not emit `emitDecoratorMetadata`; without this, Nest DI fails under Vitest.
- **Isolation/ordering:** files run sequentially in a single fork (`fileParallelism: false`, `singleFork: true`). Tests create unique customers/emails/keys, read baseline stock dynamically and pick booking dates by scanning availability, so they tolerate the shared seeded state left by earlier tests.
- **Cookies/CSRF:** `test/helpers.ts` wraps `supertest.agent` sessions. Every state-changing request sends `X-CSRF-Token` taken from the `serein_csrf` cookie, except tests that deliberately omit or corrupt it.
- **Test counts:** `test/global-setup.ts` trims all 39 data tables; the schema itself is never dropped in tests.

## What the API tests cover

### `auth.spec.ts` (9 tests)
Registration and cookie attributes, duplicate email 409, input validation details, login success/failure/unknown email with generic error, unauthenticated and cross-role access (customer → admin, customer → staff), CSRF missing/wrong/valid, refresh rotation and reuse-triggered family revocation, logout revocation, password change invalidating the current access cookie and old password, admin-disable blocking login and active sessions.

### `booking.spec.ts` (8 tests)
Availability respects 60-minute duration + 15-minute buffer, working hours and the 13:00–14:00 break; hold creation returns a ~10-minute TTL and blocks the slot; a second hold on the same slot is `409 SLOT_UNAVAILABLE`; **two simultaneous holds for the same practitioner and time yield exactly one 201 and one 409**; expired holds free the slot, reject confirmation with `HOLD_EXPIRED`, are marked `EXPIRED` by cleanup and can be re-held; service coupon quote + capped deposit math; idempotent appointment creation creates exactly one appointment and one pending payment; rescheduling frees the old slot, blocks the new slot, rejects unavailable and past times; cancellation frees the slot, rejects unpaid payment, blocks another customer and rejects re-cancellation; staff sees only own calendar and cannot open another practitioner's appointment.

### `payments.spec.ts` (4 tests)
Missing slip, missing transfer reference and invalid magic bytes are rejected and leave the payment `PENDING`; full review lifecycle: submit → duplicate transfer reference on another payment rejected (customer ownership also enforced: another customer gets 403) → owner/staff-only slip access → pending payment cannot be approved/refunded → reject with reason → customer resubmits → approve once → audit log contains `CREATED, SUBMITTED, REJECTED, APPROVED` → re-approve/re-submit rejected → appointment confirmed and paid amount recorded; partial refund keeps the appointment `CONFIRMED`, over-refund fails with `INVALID_REFUND_AMOUNT`, remaining refund marks payment `REFUNDED`, appointment `CANCELLED`, paid amount zero; further refund rejected; staff role restrictions for payment endpoints.

### `commerce.spec.ts` (4 tests)
Server-side quote ignores client prices and computes WELCOME10/GLOW150/MEMBER15 scopes, minimum spend, members-only login requirement, service-only coupon rejection in the shop, delivery fee vs. free threshold vs. pickup; idempotent order with reservation (on-hand unchanged, reserved +2), duplicate key does not double-reserve; payment approval commits stock (`SALE_OUT` with before/after), only submitted payments can be approved, owner/reception can process but customer cannot; order completion credits points once and sets `pointsAwardedAt`; invalid transitions rejected (pickup cannot be shipped; completed cannot go back; PAID cannot be set directly); full refund marks order `REFUNDED`, reverses points and records a `REVERSAL`; unpaid cancellation releases reservation (`RELEASED`), rejects payment and blocks second cancel; over-stock order returns `409 OUT_OF_STOCK`; missing address returns 400; short idempotency key returns 400; inventory adjustments record before/after, negative stock is blocked, and reception/staff receive 403 on adjustments.

### `admin.spec.ts` (8 tests)
Role/permission matrix across customer, staff, reception, manager and owner; settings update validates ranges and unknown keys, invalidates the public business cache immediately, writes an audit log and can be restored; hostile search strings are handled safely; malformed UUID/query parameters return 400; catalogue creation writes opening stock as `PURCHASE_IN`, cost price is not leaked publicly, duplicate SKU/category are 409, category deletion of an in-use category is 409, empty category delete works; all 8 report types return cards/tables with live data, CSV export has the correct content type/filename/header, invalid report type/date ranges are 400; dashboard aggregates are internally consistent; public contact endpoint returns 429 after 5 requests; `POST /api/v1/internal/maintenance` rejects missing/wrong secrets with 401 and returns the maintenance summary with the configured secret.

## End-to-end scenarios (Playwright)

Both tests use a fresh browser context and a newly registered customer with a unique email/name, then open separate contexts for reception/owner/staff. Servers are reused if already running locally, otherwise Playwright starts the API (`pnpm --filter @serein/api start`, requires a prior build) and Nuxt dev server through `webServer`.

1. **Booking lifecycle** — register → wizard (Signature Radiance Facial, Narin Thongchai, first available date/time, hold, confirm) → submit sandbox slip → reception approves in the admin payments drawer with confirmation dialog → dashboard "today's net revenue" increases by at least the ฿800 deposit (checked through the authenticated API) → customer refreshes and sees `Confirmed` + "Payment approved" → staff portal opens the upcoming appointment, checks in, starts and completes the service (with confirmation) → customer sees `Completed` and the completion notice → owner searches the appointment in `/admin/appointments` and sees `Completed`, then loads the dashboard.
2. **Commerce lifecycle** — capture baseline stock for SKU `SER-001-1` via authenticated API → shop Renewal Serum → add to bag → cart shows ฿2,490.00 → apply WELCOME10 → ฿2,241.00 → checkout with store pickup → place order → submit sandbox slip → approve via authenticated admin API → API stock check confirms on-hand decreased by 1 → customer refreshes and sees `Paid` → owner opens the order in `/admin/orders`, starts processing, marks ready for pickup, completes it with confirmation → customer sees `Completed`, completion notice and membership earn line → API confirms `SALE_OUT` movement → product sales report includes Renewal Serum → Reports UI table renders and the browser downloads `serein-products-*.csv`.

## Test data and determinism

`apps/api/src/db/seed.ts` creates fixed UUID-style IDs, relative dates anchored to the seed day in Asia/Bangkok, deterministic pseudo-random choices, and no external network calls. Re-running `db:seed` on a non-empty database is a no-op; tests always truncate and reseed through the explicit test global setup.

## Production verification

`e2e/playwright.remote.config.ts` runs the same two journeys with no local web servers against `E2E_BASE_URL` (default `https://serein-studio.netlify.app`). `e2e/scripts/remote-smoke.mjs` is a faster read-only check of 12 public/admin/customer views against a deployed site. The hosted database was restored from the pristine seed dump after the remote E2E run.

## What is not automated

- **Email/SMS delivery** — not implemented, so not tested.
- **Real payment gateway callbacks/webhooks** — provider is sandbox-only; signature verification and retry behaviour are out of scope.
- **Manual accessibility audit with assistive technology** — automated axe-core scanning finds 0 WCAG A/AA violations on 22 pages, but no manual keyboard, zoom or screen-reader pass is included.
- **Docker container runtime** — CI builds both Docker images and Compose config validates, but `docker compose up` was not run on this host (Docker Desktop unavailable).
- **PDF slip upload E2E** — magic-byte validation covers PNG/JPEG/WebP/PDF in code and PNG/HTML-like content are tested; Playwright uploads a PNG sample only.
- **Load/performance testing** — not performed. The concurrency test covers correctness under one simultaneous race, not sustained load.
- **Automatic unpaid-order expiry job** — no job exists in this release, so none is tested (appointment expiry exists and is covered by service tests and the maintenance endpoint).
- **Netlify scheduled-function timer** — verified from Netlify function logs: the five-minute schedule runs and receives HTTP 200 from the API. The local test suite invokes the endpoint and services directly rather than waiting for a cron tick.

## Running

```bash
pnpm --filter @serein/shared test
pnpm --filter @serein/web test
pnpm --filter @serein/api test
pnpm --filter @serein/e2e test
# or everything via Turborepo (includes Playwright because e2e is a workspace package)
pnpm test
# deployed site
node e2e/scripts/remote-smoke.mjs https://serein-studio.netlify.app
node e2e/scripts/axe-audit.mjs https://serein-studio.netlify.app
E2E_BASE_URL=https://serein-studio.netlify.app pnpm --filter @serein/e2e exec playwright test --config=playwright.remote.config.ts
```

The E2E suite expects the dev seed in `DATABASE_URL`, and the configured demo accounts unchanged.
