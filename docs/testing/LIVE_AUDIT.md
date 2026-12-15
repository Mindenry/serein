# Live Completeness and Security Audit

**Date:** 15 December 2026
**Target:** <https://serein-studio.netlify.app> (Netlify deploy `6b213c262c4bb949ae8cd102`)
**Repository:** `E:\Code\serein`, branch `main`
**Scope:** public storefront, customer account, admin workspace, staff portal, API, headers/cookies/CSRF/CORS, dependency audit, production assets, Netlify branding and deployment configuration.

## Result in one paragraph

The deployed demo is functional end to end and all automated checks in this audit pass. The audit found and fixed six issues: Netlify was injecting its free-plan "Powered by Netlify" HUD badge, the customer **Orders** page called a nonexistent endpoint (`/me/orders`) and rendered an error, `/robots.txt` and `/sitemap.xml` returned the SPA HTML instead of real files, `zod` 3.25.76 carried a high-severity advisory, the earlier Netlify CLI deploy path issue, and the first GitHub Actions run failed because Turbo filtered test environment variables out of child tasks (the workflow now writes the repo-root `.env`; run `49551151802` passed). What remains is a documented set of non-demo gaps (SPA soft 404, dependency advisories in Nuxt/tar build tooling, no CSP, sandbox payments, no email/SMS, no multi-branch, Thai strings not localized, Docker images not built). See [Remaining gaps](#remaining-gaps-not-blocking-the-demo).

## What was checked and the evidence

### 1. Netlify branding removed

Netlify's free tier injected a `/.netlify/scripts/hud` script and a `srcdoc` iframe with id `nl-badge-frame`, title `Powered by Netlify`, fixed at the bottom-right of every page. Setting the site property `built_with_badge_enabled=false` through `PATCH /api/v1/sites/{site_id}` removes it. Verified in a live Chromium session after the change:

- `GET /api/v1/sites/{site_id}` returned `built_with_badge_enabled: false`.
- No `#nl-badge-frame`, no `#nl-hud-frame`, no `<script src="/.netlify/scripts/hud">` and no request to that URL.
- No "Powered by Netlify" or "Built with Netlify" text in the rendered DOM.
- The same check runs at the end of `e2e/scripts/audit-live.mjs` on every audit.

To make the change on another site: `netlify api updateSite --data '{"site_id":"<id>","body":{"built_with_badge_enabled":false}}'` (or the same PATCH above).

### 2. Automated live audit — 51 pages, 48 checks, 64 links

Script: `node e2e/scripts/audit-live.mjs https://serein-studio.netlify.app` (reads the site and writes `%TEMP%/serein-live-audit.json`; it only performs read-only browsing plus one login/logout and a missing-secret maintenance call).

| Area | Coverage | Result |
| --- | --- | --- |
| Public pages | home, about, services, a service detail, shop, a product detail, promotions, locations, contact, policies, login, register, cart, anonymous `/booking` redirect, unknown route, two deep-link direct loads | 17/17 HTTP 200, `h1` present, correct content |
| Customer account | overview, appointments list + detail, orders list + detail, payments, membership, addresses, profile & security, notifications | 10/10 load with real data; zero API errors |
| Admin workspace | dashboard, calendar, appointments, orders, payments, products, services, inventory, staff, schedules, customers, promotions, membership, reports, settings, audit logs | 16/16 load; zero API errors |
| Staff portal | `/staff` as `narin@serein.example` | Loads own overview/calendar |
| Mobile 390×844 | home, shop, services, login, cart, customer account, customer booking | 7/7, no horizontal overflow |
| Page quality (all 51) | page errors, console errors, failed `/api/v1` responses, missing `h1`, broken images, images without `alt`, unnamed buttons/links, form controls without labels | 0 of each |
| Internal links | 64 unique `href` targets harvested from public pages, followed with redirects | 64/64 return 200 |
| Static assets | `/robots.txt` (`text/plain`), `/sitemap.xml` (`application/xml`), `/favicon.svg` (`image/svg+xml`), sample slip (`image/png`) | 200 with correct content type |
| Static headers | `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `Permissions-Policy`, HSTS | Present; CSP absent (documented) |
| Function headers | `x-powered-by` absent, `X-Content-Type-Options: nosniff`, HSTS | Present |
| CORS | `Origin: https://serein-studio.netlify.app` allowed; `Origin: https://evil.example` gets no `Access-Control-Allow-Origin` | Pass |
| API status checks | health, ready, public business/services/products/testimonials/promotions/categories, anonymous `/auth/me` 401, anonymous `/admin/dashboard` 401, unknown account route 404, `/api/docs` and `/api/docs-json` 404 on the serverless bundle | 14/14 |
| Cookie flags | Owner login via API: `serein_access` (`HttpOnly`, `Secure`, `SameSite=Lax`), `serein_refresh` (`HttpOnly`, `Secure`, `Path=/api/v1/auth`), `serein_csrf` (readable, `Secure`) | Pass |
| CSRF | Cookie-authenticated `POST /auth/logout` with no token → 403, wrong token → 403, correct token → 201 | Pass |
| Authorization | Customer `/api/v1/admin/dashboard` → 403; customer `/admin` page shows no dashboard; staff `/api/v1/admin/dashboard` → 403 | Pass |
| Maintenance | `POST /api/v1/internal/maintenance` without secret → 401 (with the real secret on the host it returned 200 with the maintenance summary) | Pass |
| Not-found page | Unknown route renders "This page has slipped away." | Pass, with soft-404 caveat |
| Branding | Netlify badge/HUD absent | Pass |

### 3. Production journeys and smoke on the final deploy

- `E2E_BASE_URL=https://serein-studio.netlify.app pnpm --filter @serein/e2e exec playwright test --config=playwright.remote.config.ts` → **2/2 passed**: booking → deposit slip upload → reception approval → staff check-in/start/complete → admin sees completion; product purchase → coupon → pickup → slip upload → approval → order processing → completion → loyalty points → reports/CSV download.
- `node e2e/scripts/remote-smoke.mjs https://serein-studio.netlify.app` → **13/13 passed**, now including the customer orders list.
- `GET /api/v1/health/ready` → `200 {"status":"ready","checks":{"database":"up","redis":"disabled"}}`.
- The Neon database was restored from the pristine seed dump after the mutating E2E run (48 users, 60 orders, 236 appointments, 217 payments, 28 products).

### 4. Local verification on the final code

| Check | Result |
| --- | --- |
| `pnpm lint` | 6 Turbo tasks passed |
| `pnpm typecheck` | 6 Turbo tasks passed |
| `pnpm test -- --force` | **47 tests passed**: shared 7, web 5, API 33, Playwright 2 |
| `pnpm build:netlify` + `pnpm deploy:netlify` | SPA + `api` function + `maintenance` function deployed |
| GitHub Actions `verify` job (run `49551151802`) | Passed: install, PostgreSQL/Redis services, test database, builds, Netlify bundle, migrate/seed, lint, typecheck, Playwright install, tests/E2E |
| `docker compose -f infra/docker/docker-compose.yml config --quiet` | Valid |

### 5. Dependencies (`pnpm audit --prod`)

Before this pass: 39 advisories (22 high, 14 moderate, 3 low). After upgrading `zod` from 3.25.76 to 4.6.6 in `@serein/shared` and `@serein/api` (typecheck and all tests passed unchanged): **38 advisories (21 high, 14 moderate, 3 low)** remain, all in Nuxt/build tooling:

| Package | Severity | Path | Notes |
| --- | --- | --- | --- |
| `tar` 7.5.24 (22 advisories) | high / moderate | `nuxt > @nuxt/nitro-server > nitropack > @vercel/nft > @mapbox/node-pre-gyp > tar` | Build-time archive extraction only; not included in the request path of the hosted static SPA. Fix requires upstream bump to `tar >= 8.0.2`. |
| `nuxt` / `@nuxt/nitro-server` / `@nuxt/schema` / `@nuxt/vite-builder` | moderate / low | direct `nuxt@3.21.11` | Advisories cover dev-server file exposure, case-variant route rules, server islands and island prop collisions; patched in Nuxt 4.6.x. The hosted deployment is a static SPA without a running Nitro server, so these apply mainly to local/Docker SSR mode. Upgrade to Nuxt 4 is a separate breaking-change task. |
| `css-what` 7.0.0, `minimatch` 10.2.6 | moderate | Nuxt tooling | Build/dev tooling. |

## Issues found and fixed in this pass

1. **Netlify HUD badge ("Powered by Netlify")** was injected on production despite not existing in the codebase. Removed via the site's `built_with_badge_enabled` setting and verified absent in the browser.
2. **Customer `/account/orders` was broken** — the page requested `GET /api/v1/me/orders`, which does not exist (API route is `GET /api/v1/orders`), producing a 404 and the "We couldn't load your orders." error state. Fixed in `apps/web/pages/account/orders/index.vue`; verified live with the audit and added to `remote-smoke.mjs`.
3. **`robots.txt` and `sitemap.xml` were SPA HTML** — the `/*` fallback returned `index.html` with 200 `text/html`. Added `apps/web/public/robots.txt` (disallows `/admin`, `/account`, `/staff`, `/api/`, `/cart`, `/checkout`; references the sitemap) and `apps/web/public/sitemap.xml` (8 static public pages + 12 service slugs + 28 product slugs = 48 URLs). Both now serve with the correct content types.
4. **High-severity Zod advisory** — `zod` 3.25.76 is affected by GHSA-mrhx-c7xc-m3w5 (memory exhaustion). Upgraded to 4.6.6 in shared and API; the existing schemas, tests and production bundle work unchanged.
5. **Netlify CLI deploy in a monorepo** — the CLI rejected the workspace root and misresolved staging paths inside the git repo; `scripts/deploy-netlify.mjs` now stages in the OS temp directory and deploys with absolute `--dir`/`--functions` paths.

## Remaining gaps (not blocking the demo)

| Area | Gap | Impact / recommendation |
| --- | --- | --- |
| Hosting / SEO | Unknown routes return HTTP 200 with the client-rendered not-found page (SPA soft 404). The hosted site is client-rendered, so non-JS crawlers see only the shell and generic meta tags. | Add SSR/prerendering (Nuxt 4 preset or an edge function) before content-driven SEO matters. `robots.txt` and `sitemap.xml` now exist. |
| Dependencies | Nuxt 3.21.11 has moderate/low advisories fixed only in Nuxt 4.6.x; `tar` 7.5.24 in the build chain has high/moderate advisories. | Plan a Nuxt 4 upgrade with visual regression; pin/override `tar >= 8.0.2` after checking `node-pre-gyp` compatibility. Hosted static SPA does not run Nitro, limiting current exposure. |
| Security headers | No Content-Security-Policy on static assets or API responses. | Add CSP gradually (self-hosted fonts/images, inline styles currently used by Vue scoped styles). |
| Auth / accounts | No email verification, self-service password reset, MFA, or forced staff password change. Rate limits are per instance. | Required before public onboarding. |
| Payments | Sandbox-only provider, no real gateway or webhook verification. | Expected for this demo; implement a live `PaymentProvider` and reconciliation before charging money. |
| Notifications | In-app only; no email/SMS delivery. | Integrate an email/SMS provider and move reminders to it. |
| Product scope | Single branch, English-only UI (Thai fonts bundled), no VAT/tax engine, shipping carrier integration, POS or gift cards. | Listed as remaining work in `docs/product/REQUIREMENTS.md`. |
| Operations | Docker images not built or run on this host (Compose config validates); the Netlify scheduled function's automatic cron firing was not observed in logs (the endpoint it calls was verified manually); no load test or axe/screen-reader audit; Neon and Netlify free plans. GitHub Actions CI passes (run `49551151802`, with PostgreSQL 18 and Redis service containers, including E2E). | Build images, observe one scheduled run in Netlify logs, load-test, run an accessibility audit, and move to paid infrastructure before real customer data. |
| Accessibility | Automated heuristic checks only (headings, labels, accessible names, alt attributes, overflow); no axe-core, keyboard-only or screen-reader pass. | Run a formal WCAG 2.2 AA audit. |
| Database | Free Neon plan; backups are manual dumps; no PITR/SLA. | Move to a paid plan with verified backups/PITR before launch. |

## Reproduce

```bash
node e2e/scripts/audit-live.mjs https://serein-studio.netlify.app
node e2e/scripts/remote-smoke.mjs https://serein-studio.netlify.app
E2E_BASE_URL=https://serein-studio.netlify.app pnpm --filter @serein/e2e exec playwright test --config=playwright.remote.config.ts
pnpm audit --prod
```
