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
| Local unit + integration + E2E | `pnpm test -- --force` | **Passed** — 6 Turbo tasks, **49 tests passed, 0 failed** (shared 7, web 5, API 35 across 6 files, Playwright 2). |
| Production E2E | `E2E_BASE_URL=https://serein-studio.netlify.app pnpm --filter @serein/e2e exec playwright test --config=playwright.remote.config.ts` | **Passed** — 2/2 full customer journeys on the final deploy `6b215e5c1b55f412042ce2df` against the live site and Neon database. Neon was restored from the pristine seed dump afterwards. |
| Live audit (final deploy) | `node e2e/scripts/audit-live.mjs https://serein-studio.netlify.app` | **Passed** — 51 pages, 48/48 checks, 64/64 internal links return 200, zero page/console/API errors, zero broken images or unlabeled controls, no horizontal overflow on seven 390 px views. One low-severity note: SPA soft-404. Full report: [LIVE_AUDIT.md](LIVE_AUDIT.md). |
| Production smoke | `node e2e/scripts/remote-smoke.mjs https://serein-studio.netlify.app` | **Passed** — 13/13 read-only checks (public, owner/admin, customer including orders list, redirect for anonymous booking). |
| Production readiness | `GET /api/v1/health/ready` | **200** `{"status":"ready","checks":{"database":"up","redis":"disabled"}}`. |
| Maintenance endpoint | `POST /api/v1/internal/maintenance` | **200** with the configured secret (`expiredHolds`, `expiredAppointments`, `remindersSent`, `expiredPoints`, `durationMs`); **401** without it. |
| Production build | `pnpm build` | **Passed** — 4 builds successful (shared, types, api, web). |
| Netlify build + deploy | `NETLIFY_SITE_ID=… pnpm deploy:netlify` | **Passed** — SPA, API function and maintenance function uploaded; final deploy `6b215e5c1b55f412042ce2df` live at the production URL. |
| Accessibility scan | `node e2e/scripts/axe-audit.mjs https://serein-studio.netlify.app` | **Passed** — 22 pages scanned with axe-core (`wcag2a`, `wcag2aa`, `wcag21a`, `wcag21aa`, `wcag22aa`), **0 violations**. Baseline before fixes was 41 serious violations. |
| Dependency audit | `pnpm audit --prod` | **0 vulnerabilities** after Nuxt 4.7.1 and pnpm overrides `tar@^8.1.8`, `minimatch@^11.0.8`. |
| Scheduled maintenance | Netlify function logs (`netlify logs --function maintenance`) | **Verified** — function fired every 5 minutes (e.g. 13:55, 14:00, 14:05, 14:10, 14:15 UTC) and logged HTTP 200 from the API each time. |
| GitHub Actions CI | `verify` and `docker` jobs on `Mindenry/serein`, final run `49582510126` on `bb67e51` | **Passed** - PostgreSQL 18 and Redis service containers, builds, Netlify bundle, migrate/seed, lint, typecheck, 49 tests including E2E, plus Docker image builds for API and web. Earlier failure cause (Turbo strips job env vars from task processes) stays fixed by writing `.env` from the job environment before tests. |
| Compose validation | `docker compose -f infra/docker/docker-compose.yml config --quiet` | **Valid** (PostgreSQL 18 + Redis + API + web; images are built in CI, containers not started on this host). |

## Visual redesign pass (15 December 2026)

The UI was rebuilt around the "Nocturne Botanica" direction (ADR-017). `apps/web/assets/css/atelier.css` is a new design layer loaded after `main.css`; the home page, header, footer and auth layout were rewritten and the account, booking, checkout, admin and staff screens were restyled through the shared tokens. `@fontsource/ibm-plex-mono` was added for data labels.

Visual review found and fixed these defects:

- Public product and service category counts returned `0` because Drizzle rendered correlated subqueries without table qualifiers in single-table queries. The queries in the public catalog, admin catalog and admin promotions list now use table-qualified raw SQL; `apps/api/test/catalog.spec.ts` asserts that category counts are non-zero and sum to the active totals.
- Cart item rows kept the empty-state wrapper when the cart hydrated, leaving the bag squeezed into a centred panel. Both root branches in `cart.vue` now carry distinct keys, which fixes the production SPA render.
- Mobile footer columns, stretched status badges, appointment detail rows, shop search-icon padding and the footer wordmark contrast were corrected during the same pass.
- The mobile booking panel overflowed by 10 px at 390 px because a grid track could grow to its content width; the page grids now collapse to `minmax(0, 1fr)` and the overflow is gone.

Final verification on deploy `6b215e5c1b55f412042ce2df`:

| Check | Result |
| --- | --- |
| `pnpm lint` | Passed, 6 tasks. |
| `pnpm typecheck` | Passed, 6 tasks. |
| `pnpm test -- --force` | Passed, 49 tests (shared 7, web 5, API 35, Playwright 2). |
| `pnpm build:netlify` | Passed; static SPA shell, API function and maintenance function produced and deployed. |
| Remote Playwright journeys | 2/2 passed against the live deploy. |
| Remote smoke | 13/13 read-only checks passed. |
| Live audit | 51 pages, 48/48 checks, 64/64 links, one low note (SPA soft 404). |
| axe-core scan | 22 pages, 0 WCAG A/AA violations. |
| `pnpm audit --prod` | 0 vulnerabilities. |
| Neon database | Restored from the pristine seed dump after the mutating remote journeys (48 users, 28 products, 12 services). |

## Platform change: MySQL 8.4 to PostgreSQL 18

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
4. **`zod` 3.25.76 high advisory (GHSA-mrhx-c7xc-m3w5)** — upgraded to `zod@4.6.6` in shared and API; lint, typecheck, all 47 tests and the deployed journeys pass unchanged. At that point `pnpm audit --prod` still listed Nuxt 3.21.11 and `tar` 7.5.24 advisories; the later hardening pass below upgraded Nuxt to 4.7.1 and added pnpm overrides, bringing the report to 0 vulnerabilities.
5. **Netlify CLI deploy staging** — already handled by `scripts/deploy-netlify.mjs` (temp-dir staging + absolute paths) and re-used for this deploy.

The local 47-test suite and both remote E2E journeys were re-run after these fixes. The Neon database was restored from the pristine seed dump after the mutating remote E2E run. Remaining gaps are listed in [LIVE_AUDIT.md](LIVE_AUDIT.md#remaining-gaps-not-blocking-the-demo).

## Unit tests

### `@serein/shared` — 7 passed
- money helpers: parsing/formatting decimal strings without drift, rejecting over-precision and float drift, percent/basis-point and multiplication arithmetic, THB formatting.
- coupon calculation: capped percentage discounts, fixed discount limited to eligible items, never exceeding the basket.
- time helpers: clock-time parsing and interval overlap boundaries.

### `@serein/web` — 5 passed
- Bangkok date arithmetic across month/year boundaries, weekday mapping, admin `datetime-local` → UTC, display formatting in `Asia/Bangkok`, money/status/initials formatting.

## API integration tests — 35 passed (6 files)

```
✓ test/auth.spec.ts     (9 tests)
✓ test/booking.spec.ts  (8 tests)
✓ test/commerce.spec.ts (4 tests)
✓ test/payments.spec.ts (4 tests)
✓ test/admin.spec.ts    (8 tests)
test/catalog.spec.ts  (2 tests)
Test Files  6 passed (6)
Tests       35 passed (35)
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

`e2e/scripts/remote-smoke.mjs` checks 13 views on the deployed site: home (hero + API catalogue data), shop product list, services list, anonymous `/booking` redirect to sign-in, owner login + dashboard, admin payments list, admin calendar, admin reports, customer account overview, appointments, orders list, membership and opening the booking wizard. All 13 passed with no page errors or 5xx responses, including after the final database restore.

## Final hardening pass (15 December 2026)

After the first production deploy the codebase went through another pass:

- **Nuxt 4.7.1 upgrade** (with vue-router 5.7.1) and pnpm overrides for `tar` and `minimatch`; fixed 13 indexed-access type errors surfaced by Nuxt 4's stricter TypeScript config. `pnpm audit --prod` went from 39 advisories to 0.
- **Accessibility:** added `e2e/scripts/axe-audit.mjs` with `@axe-core/playwright`. The first scan found 41 serious violations across 22 pages; after darkening muted and bronze text tokens, replacing reduced-opacity calendar events, changing staff avatars to a dark background with a colour ring, adding `role="img"` to star ratings and removing redundant `aria-label` attributes, the scan returns 0 violations on all 22 pages.
- **Static CSP** added to `netlify.toml`, plus Open Graph and Twitter card meta tags and a 1200x630 `og-image.jpg`. The live audit checks the CSP header and content.
- **Add to calendar:** appointment detail pages download a valid `.ics` file for active appointments; verified on the deployed site with no console errors.
- **CI:** the workflow now runs a `docker` job that builds both Dockerfiles on Ubuntu. GitHub Actions did not run Docker containers, only image builds.
- **Scheduled maintenance:** Netlify function logs confirm the five-minute schedule is executing and the API returns 200.
- **Final local checks after these changes:** lint 6/6, typecheck 6/6, 47 tests passed (shared 7, web 5, API 33, Playwright 2).
- **Final deployed checks:** live audit 51 pages / 48 checks / 64 links, axe 22 pages / 0 violations, smoke 13/13, deployed Playwright journeys 2/2. The Neon database was restored to the pristine seed dump afterwards.

## Not verified in this environment

- **Docker container runtime** — Docker Desktop is still unavailable on this Windows host, so images build in GitHub Actions but `docker compose up` was not run. Compose config validates and the Dockerfiles follow the same install/build steps used locally.
- **Load/performance testing** — serverless cold starts were observed informally (1–3 s) but no load test or latency budget was measured.
- **Manual screen-reader and keyboard audit** — automated axe scan reports 0 WCAG A/AA violations, but no manual assistive-technology pass was done.
- **Live payment gateway, email/SMS delivery** — not implemented (sandbox provider and in-app notifications only).
- **Backup restore drill from an automated backup** — manual dump restores into Neon were used during delivery; no scheduled backup job or measured RTO/RPO drill exists yet.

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

## Completion systems — 18 December 2026

Run on the same host against the local PostgreSQL/Redis services. Commands actually executed:

| Check | Command | Result |
| --- | --- | --- |
| Review API tests | `pnpm --filter @serein/api exec vitest run reviews` | **Passed** — 17 tests: public list/summary (approved only, pagination, validation), customer eligibility (403 without a completed order or visit), duplicate guard (409), edit re-enters moderation, ownership (404), admin queue/approve/reject/delete, `settings:read` enforcement (403 for the staff role). Written test-first (red → green per task). |
| Full suite | `pnpm test` | **Passed** — 6 Turbo tasks: shared 7, web 5, API 52, Playwright 4 (2 journeys + 2 palette). |
| Lint / typecheck | `pnpm lint`, `pnpm typecheck` | **Passed** — 6/6 tasks each. |
| Build | `pnpm build` | **Passed** — web build complete in 12.6 s. |
| axe-core | `node e2e/scripts/axe-audit.mjs http://localhost:3000` | **Passed** — 23 pages (now including `/admin/reviews`), 0 violations. |
| Palette behaviour | Playwright probes + `storefront-tools.spec.ts` | Shortcut opens after hydration, combobox focused, default page shortcuts, catalogue search, Enter navigates, Escape closes, focus returns to the trigger, empty state copy. |
| Reviews UI | Playwright probe on `/shop/renewal-serum` | Summary 4.7 / 3 reviews, distribution bars, approved-only list, guest sees `Sign in to review` and `?review=1` stays closed, signed-in customer opens the form, short comment shows client validation, zero console errors. |
| Admin moderation | Playwright probe on `/admin/reviews` | Nav entry present, 6 seeded rows, Pending filter shows 1, Approve action updates the queue, screenshot `docs/screenshots/admin-reviews.png`, zero console errors. |
| JSON-LD | Playwright probe | `/` → `BeautySalon` + `WebSite`; product → `Product` + `BreadcrumbList` with `AggregateRating` 4.7 / 3; treatment → `Service` + `BreadcrumbList`; every block parses, zero console errors. |
| PWA | Build + preview on port 3005 | Manifest link resolves with `application/manifest+json`, icons at 192/512/maskable/180, `navigator.serviceWorker.ready` resolves with a non-null controller, `node --check public/sw.js` passes. |
| Navigation polish | Playwright probe | Loading indicator visible during a slowed navigation, `scrollY` 0 after route change, focus moved to `main[tabindex]`, reduced-motion reveals land visible (0 hidden), zero console errors. |
| Screenshots | `node e2e/scripts/screenshots.mjs` | 31 pages re-captured with the review sections and palette trigger; `admin-reviews.png` added. |

Not covered here: the deployed Netlify environment was not re-audited after these changes, and no manual screen-reader pass was run.

## Design system, footer and CI — 18 December 2026

- **Footer redesign:** compact dark footer (brand block with live Bangkok open/closed status, three link groups, meta row, back-to-top). Measured 453px tall on a 1440px viewport and 823px on 390px, 0 horizontal overflow on both, back-to-top returns `scrollY` to 0, hover underline scale 0 → 1 verified from computed styles, zero console errors, axe 23 pages 0 violations. All 31 screenshots refreshed.
- **PRODUCT.md / DESIGN.md:** captured from repository evidence at the owner's direction (no interview round; labelled unconfirmed). `impeccable doctor` reports **no drift**; `impeccable detect --json --changed` returns `[]`; DESIGN.md is kept as its compact map with the full text in `apps/web/.impeccable/design-full.md` and the sidecar in `design.json`.
- **CI:** GitHub Actions upgraded to node24 runtimes (`actions/checkout@v7`, `actions/setup-node@v7`, `pnpm/action-setup@v6`, `actions/upload-artifact@v7`) so the Node 20 deprecation annotation is gone; a run of the preceding commit passed both `verify` and `docker` jobs (run `50306545719`).
- **Catalogue ordering fix:** the initial CI run exposed seeded `created_at` ties in the `featured` sort (CI returned a different first product than local). Public product and service sorts now append an `id` tiebreak and `apps/api/test/reviews.spec.ts` derives the product name from the query instead of hardcoding it.

## Production deploy — 18 December 2026

- **Neon migration and demo data:** migration `0001` applied to the hosted database through `src/db/migrate.ts`; six synthetic reviews inserted (3 approved product, 1 approved service, 1 pending, 1 rejected) since the table was empty.
- **Deploy:** `pnpm deploy:netlify` → deploy `6b253cecdc4e6e3542cff028` is live at <https://serein-studio.netlify.app>.
- **Two defects found on the first deploy and fixed before the redeploy:** `useCatalogResolve` sent `sort=name` instead of `name_asc` (400 on completed order/appointment detail pages), and `/manifest.webmanifest` was served as `application/octet-stream` (added a `netlify.toml` header rule → now `application/manifest+json`).
- **Live verification after the redeploy:** live audit 51 pages / 48 checks / 63 links, issues `{"low":1}` (SPA soft-404 note only); remote smoke 13/13; axe 23 pages / 0 violations; remote command-palette spec 2/2; feature probe on product detail showed 4.7 average / 3 reviews, JSON-LD `AggregateRating`, active service worker with controller, live footer status, zero console errors; hosted `/api/v1/public/reviews` returned count 3 / average 4.7 for Renewal Serum. The mutating remote journeys were not re-run on production; they last passed 2/2 on 15 December.

## Auth recovery, backup drill, load test and audit — 18 December 2026

| Check | Command | Result |
| --- | --- | --- |
| Auth flow API tests | `pnpm --filter @serein/api exec vitest run auth-flows` | **Passed** — 5 tests: generic forgot-password for unknown email; reset link sets new password, verifies email, revokes the old refresh session and old password, single-use; invalid token and weak password rejected; register → verify-email marks `emailVerified`; resend requires auth and returns a fresh link then `alreadyVerified`. Full API suite 57 passing. |
| Browser recovery e2e | `pnpm --filter @serein/e2e exec playwright test auth-recovery` | **Passed** — login → Forgot password → demo link → reset form → old password rejected, new password signs in to `/account`; registration shows the demo confirmation link → `/verify-email` success state. |
| Migration 0002 | `pnpm db:generate`, migrate local + Neon | `auth_tokens` table + `users.email_verified_at`; existing accounts backfilled as verified. |
| Backup/restore rehearsal | `pg_dump` hosted Neon → `psql` into local `serein_restore_drill` | Dump 30.2 s / 902 KB (40 tables); restore 0.24 s; table, column and row counts matched (users 48, orders 60, appointments 236, payments 217, reviews 6). Details and the `pg_attver` compatibility note in `docs/operations/BACKUP_RESTORE.md`. |
| Load test (live, cold) | `node e2e/scripts/load-test.mjs https://serein-studio.netlify.app --requests 200 --concurrency 8` | 200/200 HTTP 200, 15.7 req/s, p50 339 ms, p95 1591 ms, p99 3635 ms (includes serverless cold starts). |
| Load test (live, warm) | same command, second run | 200/200 HTTP 200, 20.1 req/s, p50 350 ms, p95 751 ms, p99 1026 ms. |
| Load test (local baseline) | `node e2e/scripts/load-test.mjs http://localhost:3000 --requests 200 --concurrency 8` | 200/200 HTTP 200, 258.5 req/s, p50 22 ms, p95 68 ms, p99 91 ms. |
| Dependency audit | `pnpm audit --prod --audit-level high` | 0 vulnerabilities after a `semver` override to `^7.8.6` (fixes GHSA-rfgr-cjwv-66j6 via bullmq); CI now runs "Audit production dependencies". |
| Local suite | `pnpm test` | 6/6 tasks: shared 7, web 5, API 57, Playwright 6 (2 journeys, 2 palette, 2 auth recovery). |
| Live after deploy `6b25591ee42a33d44dfba177` | audit-live, remote-smoke, axe-audit, auth probe | Live audit 51 pages / 48 checks / 64 links (issues `{"low":1}`, the SPA soft-404 note); remote smoke 13/13; axe 26 pages / 0 violations (three new auth pages scanned); `/login` shows the forgot link, unknown-email reset answers generically with no demo link, invalid reset/verify tokens show the server error, zero console errors. |
| Fixes found by the scans | axe + browser probe | Forgot-password "Back to sign in" link failed axe `target-size` (24px) when it stood alone → made it part of a sentence; profile heading sizes aligned to the DESIGN.md ramp (28px / 15.5px), detector back to `[]`. |

Not covered here: the mutating remote customer journeys were not re-run on production in this pass (last passed 2/2 on 15 December), and there is still no manual screen-reader audit. The email provider (Resend) path is implemented but not exercised with a live API key; demo mode was tested end to end.
