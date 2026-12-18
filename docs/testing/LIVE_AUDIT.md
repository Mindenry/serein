# Live Completeness and Security Audit

**Date:** 15 December 2026
**Target:** <https://serein-studio.netlify.app> (Netlify deploy `6b215e5c1b55f412042ce2df`)
**Repository:** <https://github.com/Mindenry/serein>, branch `main`
**Scope:** public storefront, customer account, admin workspace, staff portal, API, headers/cookies/CSRF/CORS/CSP, dependency audit, production assets, Netlify branding, GitHub Actions and scheduled work.

## Result in one paragraph

The deployed demo works end to end and the automated checks pass: 51 pages audited with 48/48 checks, 64/64 internal links returning 200, zero page/console/API errors, zero axe-core WCAG A/AA violations on 22 pages, 47 local tests, 2/2 deployed Playwright journeys, 13/13 remote smoke checks and `pnpm audit --prod` reporting 0 vulnerabilities. This pass fixed the Netlify badge, the customer orders endpoint, missing `robots.txt`/`sitemap.xml`, the Zod advisory, CI environment propagation, colour contrast and ARIA issues, and upgraded Nuxt to 4.7.1. What remains is a documented set of non-demo gaps: sandbox-only payments, no email/SMS/password-reset/MFA, SPA soft 404 and no SSR, single branch, English-only UI, no tax/carrier/POS/gift cards, free-tier hosting and database, no load test, and no manual screen-reader audit.

## What was verified and how

### 1. Netlify branding removed

Netlify's free tier injected a `/.netlify/scripts/hud` script and a fixed `#nl-badge-frame` iframe titled "Powered by Netlify". The site setting `built_with_badge_enabled=false` removes it. Verified in a live Chromium session:

- `GET /api/v1/sites/{site_id}` returns `built_with_badge_enabled: false`.
- No `#nl-badge-frame`, no `#nl-hud-frame`, no `<script src="/.netlify/scripts/hud">` and no request to that URL.
- No "Powered by Netlify" or "Built with Netlify" text in the rendered DOM.
- `e2e/scripts/audit-live.mjs` repeats this check at the end of every audit.

### 2. Live audit: 51 pages, 48 checks, 64 links

Script: `node e2e/scripts/audit-live.mjs https://serein-studio.netlify.app` (read-only browsing plus login/logout and missing-secret maintenance calls; writes `%TEMP%/serein-live-audit.json`).

| Area | Coverage | Result |
| --- | --- | --- |
| Public pages | home, about, services, service detail, shop, product detail, promotions, locations, contact, policies, login, register, cart, anonymous `/booking` redirect, unknown route, two deep-link reloads | 17/17 HTTP 200, `h1` present, correct content |
| Customer account | overview, appointments list + detail, orders list + detail, payments, membership, addresses, profile, notifications | 10/10 load with real data, zero API errors |
| Admin workspace | dashboard, calendar, appointments, orders, payments, products, services, inventory, staff, schedules, customers, promotions, membership, reports, settings, audit logs | 16/16 load, zero API errors |
| Staff portal | `/staff` as `narin@serein.example` | Loads own overview/calendar |
| Mobile 390x844 | home, shop, services, login, cart, customer account, customer booking | 7/7, no horizontal overflow |
| Page quality | page errors, console errors, failed `/api/v1` responses, missing `h1`, broken images, images without `alt`, unnamed buttons/links, form controls without labels | 0 of each |
| Internal links | 64 unique `href` targets from public pages, followed through redirects | 64/64 return 200 |
| Assets | `/robots.txt` (`text/plain`), `/sitemap.xml` (`application/xml`), `/favicon.svg` (`image/svg+xml`), sample slip (`image/png`), `/og-image.jpg` (`image/jpeg`, 92 KB) | 200 with correct content types |
| Static headers | `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `Permissions-Policy`, HSTS, `Content-Security-Policy` (`default-src 'self'`, `frame-ancestors 'none'`, `object-src 'none'`) | Present |
| Function headers | `x-powered-by` absent, `X-Content-Type-Options: nosniff`, HSTS | Present |
| CORS | site origin allowed; `https://evil.example` gets no allow-origin header | Pass |
| API status checks | health, ready, public business/services/products/testimonials/promotions/categories, anonymous `/auth/me` 401, anonymous `/admin/dashboard` 401, unknown account route 404, `/api/docs` and `/api/docs-json` 404 in the serverless bundle | 14/14 |
| Cookie flags | owner login: `serein_access` (`HttpOnly`, `Secure`, `SameSite=Lax`), `serein_refresh` (`HttpOnly`, `Secure`, `Path=/api/v1/auth`), `serein_csrf` (readable, `Secure`) | Pass |
| CSRF | cookie-authenticated `POST /auth/logout` with no token 403, wrong token 403, correct token 201 | Pass |
| Authorization | customer admin API 403 and no admin dashboard shell; staff admin API 403 | Pass |
| Maintenance | missing secret 401; with the configured secret 200 and a summary payload | Pass |
| Not-found page | unknown route renders "This page has slipped away." | Pass, with soft-404 note |
| Branding | Netlify badge/HUD absent | Pass |

One low-severity note remains in the audit output: unknown routes return HTTP 200 with the client-rendered not-found page (SPA soft 404).

### 3. axe-core accessibility scan: 22 pages, 0 violations

Script: `node e2e/scripts/axe-audit.mjs https://serein-studio.netlify.app` with `@axe-core/playwright` tags `wcag2a`, `wcag2aa`, `wcag21a`, `wcag21aa`, `wcag22aa`.

Pages scanned anonymously, as customer, as owner and as staff: home, shop, product detail, services, service detail, promotions, contact, policies, login, register, mobile home, mobile shop, account overview, account appointments, account orders, account membership, booking wizard, admin dashboard, admin calendar, admin payments, admin reports, staff portal.

| Baseline (before fixes) | Final |
| --- | --- |
| 22 pages with findings, 41 serious violations | 22 pages scanned, 0 violations |

The first scan found colour contrast failures, prohibited `aria-label` on a plain `div`, and accessible-name mismatches. Fixes:

- Darkened the muted/bronze text tokens (`--muted`, `--muted-soft`, `--bronze`, `--bronze-deep`) so text passes 4.5:1 on paper, white, sage-soft, forest-soft and bronze-soft surfaces while keeping the warm palette.
- Replaced `opacity: 0.55` on cancelled calendar events with an explicit muted background and full-opacity text.
- Staff avatars now use the dark forest background with the practitioner colour as a border ring instead of white text on arbitrary staff colours.
- Added `role="img"` to the star rating and removed redundant `aria-label` attributes from brand links and product/service media links; links now take their names from visible text and image `alt` text.

This is an automated WCAG A/AA rule scan. It does not replace a manual keyboard, zoom or screen-reader audit.

### 4. Production journeys, smoke and local tests on the final build

- `E2E_BASE_URL=https://serein-studio.netlify.app pnpm --filter @serein/e2e exec playwright test --config=playwright.remote.config.ts` -> **2/2 passed**: booking, deposit slip upload, reception approval, staff check-in/start/complete, admin sees completion; product purchase, coupon, pickup, slip upload, approval, order processing, completion, loyalty points, reports/CSV download.
- `node e2e/scripts/remote-smoke.mjs https://serein-studio.netlify.app` -> **13/13 passed**, including the customer orders list.
- Live appointment page -> **Add to calendar** downloads a valid `serein-<number>.ics` with `BEGIN:VCALENDAR`, `UID`, `DTSTART`/`DTEND`, venue, summary and reminder; zero console errors under CSP.
- `GET /api/v1/health/ready` -> `200 {"status":"ready","checks":{"database":"up","redis":"disabled"}}`.
- Local: `pnpm lint` (6 tasks), `pnpm typecheck` (6 tasks), `pnpm test -- --force` (47 tests: shared 7, web 5, API 33, Playwright 2), `pnpm build` (4 builds).
- The Neon database was restored from the pristine seed dump after the mutating remote E2E run (48 users, 60 orders, 236 appointments, 217 payments, 28 products).

### 5. Scheduled maintenance function

Netlify function logs show the scheduled `maintenance` function firing every five minutes and receiving HTTP 200 from the API. Observed entries on 15 December 2026 include 13:55, 14:00, 14:05, 14:10 and 14:15 UTC, each logging `{"event":"scheduled.maintenance","status":200,...}` with the maintenance summary and taking roughly 150 to 750 ms.

### 6. Dependencies (`pnpm audit --prod`)

- Start of hardening: 39 advisories (22 high, 14 moderate, 3 low).
- After upgrading Zod to 4.6.6: 38 advisories (Nuxt 3.21.11 and the Nuxt build chain).
- After upgrading Nuxt to 4.7.1 (with vue-router 5.7.1) and adding pnpm overrides `tar@^8.1.8` and `minimatch@^11.0.8`: **0 vulnerabilities**.
- The overrides sit in the root `package.json` under `pnpm.overrides`; remove them once upstream releases depend on the fixed versions. Nuxt 4 also tightened indexed-access typing, which exposed and led to fixing 13 possible-undefined accesses in web code.

### 7. GitHub Actions

The workflow runs two jobs: `verify` (PostgreSQL 18 and Redis service containers, test database creation, builds, Netlify bundle, migrate/seed, lint, typecheck, Playwright install, `.env` write, tests/E2E) and `docker` (builds both Dockerfiles). Both jobs passed in run [`49562817119`](https://github.com/Mindenry/serein/actions/runs/49562817119) on 15 December 2026. The first run failed because Turbo filtered job env vars from child tasks; the workflow now writes the repo-root `.env` before tests.

## Issues found and fixed across the hardening passes

1. **Netlify HUD badge ("Powered by Netlify")** injected on production; removed via `built_with_badge_enabled=false`.
2. **Customer `/account/orders` returned 404** because it called `/api/v1/me/orders`; changed to `/api/v1/orders`.
3. **`robots.txt` and `sitemap.xml` returned SPA HTML**; added real static files (sitemap: 8 pages + 12 services + 28 products).
4. **High-severity Zod advisory**; upgraded to 4.6.6.
5. **Netlify CLI deploy in the monorepo**; script stages in a temp directory and uses absolute paths.
6. **First GitHub Actions run failed** because Turbo stripped env vars from task processes; workflow now writes `.env`.
7. **41 axe violations**; fixed contrast tokens, calendar event opacity, avatar contrast, ARIA on star ratings, and redundant `aria-label` attributes.
8. **Dependency advisories in Nuxt and tar/minimatch**; Nuxt 4.7.1 plus pnpm overrides bring `pnpm audit --prod` to 0.
9. **No CSP, no social preview, no calendar export**; added a static CSP in `netlify.toml`, Open Graph/Twitter tags with `og-image.jpg`, and `.ics` download on appointment details.

## Remaining gaps (not blocking the demo)

| Area | Gap | Impact / recommendation |
| --- | --- | --- |
| Hosting / SEO | Unknown routes return HTTP 200 with the client-rendered not-found page (soft 404). The hosted site is a static SPA, so non-JS crawlers see only the shell and generic meta tags. | Add SSR/prerendering or an edge function if search traffic matters. Open Graph/Twitter tags and `robots.txt`/`sitemap.xml` are in place. |
| Payments | Sandbox-only provider, no real gateway, webhook verification or settlement reconciliation. | Implement a live `PaymentProvider` before charging money. |
| Accounts and messaging | No email verification, self-service password reset, MFA or forced staff password change. Notifications are in-app only. | Add an email/SMS provider and the auth flows. |
| Security operations | No third-party penetration test, no automated dependency or secret scanning gate in CI, in-memory rate limits per instance, no WAF. | Add Dependabot/audit and secret scanning, a penetration test and shared rate-limit storage before scale. |
| Product scope | Single branch, English-only UI, no VAT/tax engine, shipping carrier, POS or gift cards. | Listed in `docs/product/REQUIREMENTS.md` as remaining work. |
| Hosting limits | Neon and Netlify free tiers, manual backup dumps, no load test. | Move to paid plans with backups/PITR, run a backup restore drill and a load test. |
| Docker | Dockerfiles build in CI on Ubuntu runners, but the containers were not started or exercised on this Windows host (Docker Desktop unavailable; Compose config validates). | Run the Compose `full` profile on a machine with Docker to verify container runtime. |
| Accessibility | Automated axe scan reports 0 WCAG A/AA violations on 22 pages, but there is no manual keyboard, zoom or screen-reader pass. | Run a manual WCAG 2.2 AA audit. |

## Reproduce

```bash
node e2e/scripts/audit-live.mjs https://serein-studio.netlify.app
node e2e/scripts/axe-audit.mjs https://serein-studio.netlify.app
node e2e/scripts/remote-smoke.mjs https://serein-studio.netlify.app
E2E_BASE_URL=https://serein-studio.netlify.app pnpm --filter @serein/e2e exec playwright test --config=playwright.remote.config.ts
pnpm audit --prod
```


### Final redesign deploy (`6b215e5c1b55f412042ce2df`)

The Nocturne Botanica redesign (ADR-017) was deployed on 15 December 2026 after the audit above. The same checks were re-run against the final deploy: live audit 51 pages / 48 checks / 64 links with only the low SPA soft-404 note, axe-core 22 pages / 0 violations, remote smoke 13/13, deployed Playwright journeys 2/2, and `pnpm audit --prod` 0 vulnerabilities. The redesign pass fixed a 10 px mobile booking overflow found on the earlier audit and a Drizzle correlated-subquery bug that made public category counts return 0. Neon was restored from the pristine seed dump after the remote journeys.

### Completion systems and compact footer deploy (`6b253cecdc4e6e3542cff028`) — 18 December 2026

Migration `0001` (the `reviews` table) was applied to Neon and six synthetic demo reviews were inserted (three approved on Renewal Serum, one approved on Signature Radiance Facial, one pending and one rejected for the moderation queue), then the site was deployed.

First deploy (`6b253b79d4212e84dde40b1c`) surfaced two defects, both fixed and re-verified on the redeploy:

- **Account detail pages requested an invalid sort.** `useCatalogResolve` sent `sort=name` to `/public/products` and `/public/services` on completed order and appointment detail pages; the API only accepts `name_asc`, so both calls returned 400. Fixed to `name_asc`; the live audit then reported no failed API calls on customer order or appointment detail.
- **Manifest served as `application/octet-stream`.** Added a `netlify.toml` header rule for `/manifest.webmanifest`; live now returns `application/manifest+json`.

Checks on the redeploy:

| Check | Result |
| --- | --- |
| Live audit (`audit-live.mjs`) | 51 pages, 48/48 checks, 63 internal links 200; only the low SPA soft-404 note remains (0 medium/high issues) |
| Remote smoke (`remote-smoke.mjs`) | 13/13 checks passed |
| axe-core (`axe-audit.mjs`) | 23 pages (including `/admin/reviews`), 0 WCAG A/AA violations |
| Deployed Playwright palette spec | 2/2 passed (`storefront-tools.spec.ts`, read-only) |
| Live feature probe | Product detail renders the 4.7 average and 3 approved reviews; JSON-LD `Product` carries `AggregateRating` 4.7/3 alongside `BeautySalon`, `WebSite` and `BreadcrumbList`; manifest link present; service worker active with a controller; footer status line live; guest `?review=1` keeps the form closed; zero console errors |
| Hosted API | `/api/v1/public/reviews` returns count 3 / average 4.7 for Renewal Serum and count 1 / average 5 for Signature Radiance Facial; `/api/v1/health/ready` 200 |

The two mutating customer journeys were not re-run against production on this date (they were last run on the 15 December deploy, 2/2); the local suite covers them on every run.

### Auth recovery deploy (`6b25591ee42a33d44dfba177`) — 18 December 2026

Migration `0002` (`auth_tokens` table and `users.email_verified_at`, existing accounts backfilled as verified) was applied to Neon and the site was redeployed with self-service password reset, email verification and the profile verification banner (demo mode: no Resend key configured, so links are returned to the labelled UI).

- **Live audit:** 51 pages, 48/48 checks, 64 internal links 200, issues `{"low":1}` (SPA soft-404 note only).
- **Remote smoke:** 13/13.
- **axe-core:** 26 pages (added `/forgot-password`, `/reset-password?token=invalid…`, `/verify-email?token=invalid…`), 0 violations. The first live run found one serious `target-size` violation on the standalone "Back to sign in" link; it was made part of a sentence and the scan re-ran clean.
- **Auth probe (read-only):** `/login` shows the forgot link; unknown-email reset shows the generic confirmation with no demo link; a bogus reset token shows the server's "invalid or has expired" message; a bogus verification token shows the invalid state; hosted `POST /api/v1/auth/forgot-password` answers `200 {"ok":true}` for an unknown address; zero console errors.
- **Not run on production:** a real reset (would change a demo account's password) — covered end to end by the local `auth-recovery.spec.ts` e2e (2/2). The Resend delivery path has no key in this environment and was not exercised live.
