# Test Results

**Run date:** 15 December 2026
**Host:** Windows, Node.js v26.13.0, pnpm 10.34.9
**Local services:** native PostgreSQL 18.6 (`localhost:5432`, role `serein`) and Memurai (Redis-compatible, `localhost:6379`). Redis was optional for the API under test; the test suite used DB 1.
**Hosted deployment:** <https://serein-studio.netlify.app> — static SPA + NestJS Netlify Function (`api`) + scheduled function (`maintenance`) + Neon PostgreSQL 18.7 (pooled TLS, us-east-1), no Redis.

All results below come from commands actually executed in this environment on the final code.

## Summary

| Check | Command | Result |
| --- | --- | --- |
| Lint | `pnpm lint` | **Passed** — 6 Turbo tasks successful (shared, types, api, web + dependency builds), 0 errors. |
| Typecheck | `pnpm typecheck` | **Passed** — 6 Turbo tasks successful. |
| Local unit + integration + E2E | `pnpm test -- --force` | **Passed** — 6 Turbo tasks, **47 tests passed, 0 failed** (shared 7, web 5, API 33, Playwright 2). |
| Production E2E | `E2E_BASE_URL=https://serein-studio.netlify.app pnpm --filter @serein/e2e exec playwright test --config=playwright.remote.config.ts` | **Passed** — 2/2 full customer journeys against the deployed Netlify site and Neon database. |
| Live audit (final deploy) | `node e2e/scripts/audit-live.mjs https://serein-studio.netlify.app` | **Passed** — 51 pages, 48/48 checks, 64/64 internal links return 200, zero page/console/API errors, zero broken images or unlabeled controls, no horizontal overflow on seven 390 px views. One low-severity note: SPA soft-404. Full report: [LIVE_AUDIT.md](LIVE_AUDIT.md). |
| Production smoke | `node e2e/scripts/remote-smoke.mjs https://serein-studio.netlify.app` | **Passed** — 13/13 read-only checks (public, owner/admin, customer including orders list, redirect for anonymous booking). |
| Production readiness | `GET /api/v1/health/ready` | **200** `{"status":"ready","checks":{"database":"up","redis":"disabled"}}`. |
| Maintenance endpoint | `POST /api/v1/internal/maintenance` | **200** with the configured secret (`expiredHolds`, `expiredAppointments`, `remindersSent`, `expiredPoints`, `durationMs`); **401** without it. |
| Production build | `pnpm build` | **Passed** — 4 builds successful (shared, types, api, web). |
| Netlify build + deploy | `NETLIFY_SITE_ID=… pnpm deploy:netlify` | **Passed** — SPA, API function and maintenance function uploaded; deploy live at the production URL. |
| GitHub Actions CI | `verify` job on `Mindenry/serein` run `49551151802` | **Passed** — PostgreSQL 18 and Redis service containers, builds, Netlify bundle, migrate/seed, lint, typecheck, Playwright Chromium install, 47 tests including local E2E. The first run failed because Turbo strips job env vars from task processes; the workflow now writes `.env` from the job environment before tests. |
| Compose validation | `docker compose -f infra/docker/docker-compose.yml config --quiet` | **Valid** (PostgreSQL 18 + Redis + API + web; images not built). |

## Platform change: MySQL 8.4 → PostgreSQL 18

The first implementation ran on MySQL 8.4 with `mysql2`. Netlify's free plan on the target account could not provision MySQL, Redis, Netlify DB or Netlify Server, and Netlify Database is PostgreSQL. To deliver a working hosted deployment, the data layer was ported to PostgreSQL 18:

- Drizzle schema moved to `drizzle-orm/pg-core` (`timestamp with time zone`, `jsonb`, `bytea` for slips, `integer`, `text` with TypeScript enum constraints, `varchar(36)` IDs). A fresh baseline migration `0000_true_nightmare.sql` replaced the two MySQL migrations.
- `mysql2` pool and migrator replaced with `pg` Pool and `drizzle-orm/node-postgres/migrator`. `reset`, `seed`, test global setup and error handling were updated.
- Search comparisons use `ILIKE`; upserts use `ON CONFLICT DO UPDATE`; update results read `rowCount`; `count(*)`/integer sums cast to `int`.
- Password hashing moved from native `argon2` to `hash-wasm` Argon2id (WASM). Existing node-argon2 hashes verify unchanged (verified against the SQL dump and by all auth tests).
- Payment slips moved from local disk to PostgreSQL `bytea`; the upload limit is 4 MB.
- Redis became optional (`REDIS_URL` empty disables cache and BullMQ); the serverless deployment uses a scheduled function and `POST /api/v1/internal/maintenance` for housekeeping.

After the port, the complete local suite was re-run from scratch and passed (47 tests), and both production journeys passed against the Netlify deployment.

## Live completeness audit follow-up (15 December 2026)

A full live audit (`e2e/scripts/audit-live.mjs`) and dependency audit (`pnpm audit --prod`) found five items, all fixed and re-verified on the deployed site (`6b213c262c4bb949ae8cd102`):

1. **Netlify "Powered by Netlify" badge** — Netlify's free-plan HUD injected `#nl-badge-frame` and `/.netlify/scripts/hud`. Set `built_with_badge_enabled=false` on the site; verified no badge iframe, HUD frame, HUD script or branding text in the rendered DOM.
2. **Customer orders list broken** — `/account/orders` requested `GET /api/v1/me/orders` (404). Changed to `GET /api/v1/orders`; the live audit now loads the page with no API failures and `remote-smoke.mjs` covers it.
3. **`robots.txt` / `sitemap.xml` returned SPA HTML** — the `/*` fallback served `index.html` with 200. Added `apps/web/public/robots.txt` and `apps/web/public/sitemap.xml` (48 URLs); both now return the correct `text/plain` and `application/xml` content types.
4. **`zod` 3.25.76 high advisory (GHSA-mrhx-c7xc-m3w5)** — upgraded to `zod@4.6.6` in shared and API; lint, typecheck, all 47 tests and the deployed journeys pass unchanged. Remaining `pnpm audit --prod`: 21 high, 14 moderate, 3 low, all in Nuxt 3.21.11 server/dev advisories fixed in Nuxt 4.6.x and `tar` 7.5.24 inside the Nuxt build chain (`@vercel/nft > @mapbox/node-pre-gyp`).
5. **Netlify CLI deploy staging** — already handled by `scripts/deploy-netlify.mjs` (temp-dir staging + absolute paths) and re-used for this deploy.

The local 47-test suite and both remote E2E journeys were re-run after these fixes. The Neon database was restored from the pristine seed dump after the mutating remote E2E run. Remaining gaps are listed in [LIVE_AUDIT.md](LIVE_AUDIT.md#remaining-gaps-not-blocking-the-demo).

## Unit tests

### `@serein/shared` — 7 passed
- money helpers: parsing/formatting decimal strings without drift, rejecting over-precision and float drift, percent/basis-point and multiplication arithmetic, THB formatting.
- coupon calculation: capped percentage discounts, fixed discount limited to eligible items, never exceeding the basket.
- time helpers: clock-time parsing and interval overlap boundaries.

### `@serein/web` — 5 passed
- Bangkok date arithmetic across month/year boundaries, weekday mapping, admin `datetime-local` → UTC, display formatting in `Asia/Bangkok`, money/status/initials formatting.

## API integration tests — 33 passed (5 files)

```
✓ test/auth.spec.ts     (9 tests)
✓ test/booking.spec.ts  (8 tests)
✓ test/commerce.spec.ts (4 tests)
✓ test/payments.spec.ts (4 tests)
✓ test/admin.spec.ts    (8 tests)
Test Files  5 passed (5)
Tests       33 passed (33)
Duration    ~7.8 s
```

Coverage includes authentication and session rotation, RBAC/permission enforcement, booking holds and concurrency, appointment lifecycle, checkout pricing and coupons, stock reservation/commit/release, payment slips and approval/rejection/refunds, loyalty points, reports/CSV, rate limiting, maintenance-endpoint secret enforcement, password change revocation and audit logs.

**Concurrency evidence.** `booking.spec.ts → allows exactly one of two simultaneous holds for the same practitioner and time` fires two authenticated `POST /booking/holds` requests in parallel for the same staff member and slot and asserts the sorted statuses equal `[201, 409]` with the loser receiving `SLOT_UNAVAILABLE`.

The original MySQL run initially failed (`[201, 201]`) under `REPEATABLE READ`: the waiting transaction's snapshot did not see the winner's hold after acquiring the staff row lock. The booking transactions were changed to `READ COMMITTED` with staff-row `FOR UPDATE` serialisation and the test passed. The same test still passes on PostgreSQL (which also uses `READ COMMITTED` here via Drizzle's transaction isolation setting).

**Defects found and fixed during hardening (all covered by the suite):**
1. Concurrent holds both succeeded under `REPEATABLE READ` → `READ COMMITTED` on hold/appointment/reschedule transactions; row locks retained.
2. Admin payments list returned `{}` items (missing `await Promise.all` around async mapper) → fixed.
3. Partial refund cancelled the linked appointment → cancellation now only on full refunds.
4. Password change did not invalidate the current access cookie → `users.session_invalid_before` + millisecond `iatMs` claim added.
5. STAFF role could read the admin dashboard through `dashboard:read` → permission removed; staff portal is separate.
6. `public:business` cache key mismatch served stale public info after settings updates → correct key invalidated (and cache is now optional).
7. Duplicate category slugs threw 500 instead of 409 → category-specific uniqueness check plus driver `cause` unwrapping in the exception filter.
8. Report aggregation returned inaccurate sums/rows after the PostgreSQL port → integer casts (`count(*)::int`, sum casts) and `coalesce` added.
9. Contact throttle was applied twice → duplicate guard removed and 429 mapping fixed.
10. Netlify function bundle failed on optional NestJS peer modules and a missing native `argon2` binary → optional peers stubbed at bundle time and passwords moved to `hash-wasm` Argon2id.
11. Slip storage on local disk failed on stateless functions → slips stored in `bytea` and streamed by the API.
12. Netlify CLI monorepo workspace prompt blocked root deploys → `scripts/deploy-netlify.mjs` builds, stages outside the repo and deploys absolute paths.

## End-to-end tests — local and deployed

### Local (Playwright, Chromium)

```
Running 2 tests using 1 worker
ok 1 [chromium] customer books, staff approves deposit, checks in and completes; admin sees the completed appointment (11.5 s)
ok 2 [chromium] customer buys a product, admin processes and completes the order; inventory, points and reports update (7.8 s)
2 passed (28.5 s)
```

Both journeys ran against the seeded local development database with the local API and Nuxt dev server, using real browser interactions for registration, booking wizard, slip upload, admin payment drawer approval, staff check-in/start/complete, admin order processing, customer refresh, membership, reports table and CSV download.

### Hosted on Netlify (Playwright, Chromium)

```
Running 2 tests using 1 worker
ok 1 [chromium] › tests\customer-journeys.spec.ts:63:1 › customer books, staff approves deposit, checks in and completes; admin sees the completed appointment (48.9 s)
ok 2 [chromium] › tests\customer-journeys.spec.ts:184:1 › customer buys a product, admin processes and completes the order; inventory, points and reports update (38.6 s)
2 passed (1.5m)
```

Run with `e2e/playwright.remote.config.ts` (no local web servers; base URL `https://serein-studio.netlify.app`). This exercised the real Netlify Function for every API call, including multipart slip upload, binary slip viewing, cookie/CSRF flows, CSV download, Neon persistence, customer/staff/admin sessions and the static SPA. The Neon database was restored to the pristine seed dump after these runs.

### Read-only smoke

`e2e/scripts/remote-smoke.mjs` checked 12 views on the deployed site: home (hero + API catalogue data), shop product list, services list, anonymous `/booking` redirect to sign-in, owner login + dashboard, admin payments list, admin calendar, admin reports, customer account overview, appointments, membership and opening the booking wizard. All 12 passed with no page errors or 5xx responses. After the final database restore, the same smoke passed 12/12 again.

## Not verified in this environment

- **Docker image builds and container runtime** — Docker Desktop repeatedly exited on this Windows host, so `docker compose config` was validated but `docker compose build/up` was not executed. The Dockerfiles follow the same pnpm install/build steps that passed locally.
- **Docker in CI** — the GitHub Actions workflow validates builds and tests on the runner, but it does not build or publish the Docker images.
- **Load/performance testing** — serverless cold starts were observed informally (1–3 s) but no load test or latency budget was measured.
- **Screen-reader automation and axe** — not run; WCAG 2.2 AA remains a target, not a certified result.
- **Live payment gateway, email/SMS delivery** — not implemented (sandbox provider and in-app notifications only).
- **Scheduled function automatic trigger** — the maintenance endpoint and function deployment were verified; an automatic cron firing was not waited for/inspected in the Netlify logs. The function's schedule (`*/5 * * * *`) is declared in `netlify/functions/maintenance.mts`.

## Reproduce

```bash
# Local PostgreSQL 18 and (optional) Redis on default ports, then:
pnpm install --frozen-lockfile
pnpm db:migrate
pnpm db:seed
pnpm lint
pnpm typecheck
pnpm test -- --force

# Deployed site
node e2e/scripts/remote-smoke.mjs https://serein-studio.netlify.app
E2E_BASE_URL=https://serein-studio.netlify.app pnpm --filter @serein/e2e exec playwright test --config=playwright.remote.config.ts
```
