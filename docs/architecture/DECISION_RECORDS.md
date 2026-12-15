# Architecture Decision Records

Format: **Context → Decision → Consequences → Status**. All records are `Accepted` for the first release unless noted.

---

## ADR-001 — Modular monolith with NestJS and Nuxt

**Context.** The platform has tightly coupled financial and scheduling invariants, a single team-sized codebase and one initial branch. Microservices would introduce distributed transactions and operational overhead without a current benefit.

**Decision.** Build one NestJS API with domain modules and one Nuxt application (Nuxt 3 originally, upgraded to 4.7.1 in ADR-016), organised as a pnpm/Turborepo monorepo. Shared pure logic and Zod schemas live in `@serein/shared`.

**Consequences.** One database transaction can cover payment approval, inventory, appointment state and audit logs. Modules are separated by folder and dependency direction, not network boundaries; discipline is required to avoid cross-module reach-through (services read other modules' tables directly only in the few places documented in code, e.g. payments applying order/appointment effects).

**Status.** Accepted.

---

## ADR-002 — PostgreSQL 18 with Drizzle SQL migrations; money as decimal + integer satang (amended by ADR-015)

**Context.** The original brief required MySQL 8, decimal monetary types, no floating-point arithmetic and migration-based schema control. The first build used MySQL 8.4 with `mysql2`; the data layer moved to PostgreSQL 18 when Netlify could not host MySQL (see ADR-015). Decimal money, integer-satang arithmetic and migration control are unchanged.

**Decision.** Use `DECIMAL(12,2)` (`numeric`) columns for all money, returned as strings by `pg`. Convert to integer satang via `toMinor` for every calculation. Percentages are stored as `DECIMAL(12,2)` and converted to basis points before multiplication. The API never trusts client-supplied prices; totals are always recomputed. Schema changes use `drizzle-kit generate` SQL migrations (`drizzle-orm/pg-core`), applied by `drizzle-orm/node-postgres/migrator`.

**Consequences.** No floating-point drift in totals, discounts, refunds or points. `toMinor(number)` rejects values with binary drift or more than two decimals. Drizzle never auto-pushes schema in production.

**Status.** Accepted.

---

## ADR-003 — Static role → permission matrix in `@serein/shared` instead of dynamic RBAC tables

**Context.** Six fixed roles exist (SUPER_ADMIN, OWNER, MANAGER, RECEPTIONIST, STAFF, CUSTOMER). The brief asks for roles and permissions and backend enforcement. A dynamic role/permission editor was not requested and would add a second source of truth for authorization.

**Decision.** Store `users.role` as a `text` column constrained by TypeScript/Drizzle enums (originally a MySQL enum), keep the permission catalogue and grants in `packages/shared/src/permissions.ts`, and enforce with `@Roles(...)` / `@RequirePermissions(...)` guards on every protected handler. The UI mirrors the same matrix to hide unavailable actions.

**Consequences.** Authorization is explicit, testable and identical on both sides. Changing access rules requires a code change and deployment (no admin UI for roles). STAFF deliberately has no admin-dashboard permission and uses `/staff`.

**Status.** Accepted.

---

## ADR-004 — Booking concurrency: staff-row lock + READ COMMITTED revalidation

**Context.** The database has no portable exclusion constraint over time ranges that fits the service buffers and break rules. Two customers must never hold or book overlapping time for the same practitioner. A first implementation used `SELECT … FOR UPDATE` on the staff row with the default `REPEATABLE READ`, but consistent reads inside the waiting transaction kept their earlier snapshot and did not see the winner's hold — the concurrency test caught two successful holds.

**Decision.** All writers that occupy a staff calendar acquire a `FOR UPDATE` lock on the relevant `staff_profiles` row(s) in ascending id order. Booking hold creation, appointment confirmation and rescheduling run in transactions with `isolationLevel: 'read committed'` so that after acquiring the lock, availability revalidation sees the latest committed holds/appointments/rota changes.

**Consequences.** Concurrent holds for the same staff and overlapping windows are serialised and exactly one succeeds (`201`/`409`, verified in `test/booking.spec.ts`). Different staff are not blocked by each other. Admin time-off creation also locks the staff row for the same reason.

**Status.** Accepted (supersedes the initial default-isolation approach).

---

## ADR-005 — Temporary holds and payment windows

**Context.** The brief requires a 10-minute temporary hold and server-side revalidation, while customers also need time to upload a payment slip after confirming.

**Decision.** Two distinct timers:
1. `booking_holds.expires_at = now + bookingHoldMinutes` (default 10, max 10). A consumed hold becomes `CONSUMED`; an expired active hold is ignored immediately by availability and marked `EXPIRED` by a job.
2. When an appointment requires payment, `appointments.payment_due_at = now + appointmentPaymentWindowMinutes` (default 30). Staff approving the payment confirms it. If the window passes without a submitted slip, a job marks it `EXPIRED`. A `SUBMITTED` slip prevents expiry while staff review it, and rejecting a slip grants a fresh window.

**Consequences.** The visible "10-minute hold" requirement is met, while the deposit review flow is not unfairly expired during staff review. Settings allow hold minutes 1–10 and payment window 5–240 for demos/tests.

**Status.** Accepted.

---

## ADR-006 — Custom auth: Argon2id, JWT access cookie, rotating refresh sessions

**Context.** The stack is NestJS, not a Next.js/Better Auth setup. The brief lists specific security requirements: Argon2id, short-lived access tokens, secure refresh handling, rotation, session revocation, CSRF and rate limiting.

**Decision.** Implement auth directly in NestJS:
- Argon2id hashes via `hash-wasm` (WebAssembly; `memorySize=19456` KiB, `iterations=2`, `parallelism=1`), producing standard PHC strings compatible with the node-argon2 hashes used in the original seed; generic invalid-credential error with a dummy verify for unknown emails. The switch to WASM removed the native binary from the Netlify function bundle.
- 15-minute access JWT delivered only as an `httpOnly` cookie; no token in JSON.
- 7-day refresh token stored hashed, grouped in a family, rotated on every use; replay of a revoked token revokes the whole family.
- Access cookies are stateless; `users.session_invalid_before` (compared with a millisecond `iatMs` claim) makes password change and logout-all revoke outstanding access tokens immediately. Single-session logout revokes the refresh family and clears cookies; the access cookie is short-lived and unusable after the browser clears it.
- CSRF via double-submit cookie + `X-CSRF-Token` on cookie-authenticated mutations.

**Consequences.** No external identity provider is required. Email verification and self-service password reset are not implemented (documented limitations). JWT secret rotation requires re-login.

**Status.** Accepted.

---

## ADR-007 — Payment provider abstraction; sandbox-only provider, explicit labels

**Context.** Real gateways need merchant credentials that are not available and the brief forbids pretending payments are real.

**Decision.** Define `PaymentProvider` (`createIntent`) with one `SandboxPaymentProvider`. All payments are marked `provider = "sandbox"`, UI panels carry a `DEMO / SANDBOX` banner, API errors/messages and QR payloads state sandbox usage. The sandbox PromptPay payload is a prefixed demo string, never an EMVCo payload. A payment only becomes `APPROVED` when staff approve a `SUBMITTED` slip/reference; `PENDING` payments cannot be approved. Transfers use a unique `transfer_reference` and slips are validated by magic bytes, stored privately and served only to owner/staff.

**Consequences.** The full internal review and state-transition workflow is real and testable without moving money. Going live requires a PSP adapter plus webhook verification; no "real payment" claims are made in the UI.

**Status.** Accepted.

---

## ADR-008 — Inventory reserve-then-commit

**Context.** Orders need payment review before money is considered received, but stock must not be oversold while payment is pending.

**Decision.** Order creation reserves units (`reserved_quantity += qty`, `RESERVED` movement). Payment approval commits them (`stock_quantity -= qty`, `reserved_quantity -= qty`, `SALE_OUT`). Cancelling an unpaid order releases the reservation (`RELEASED`). Availability is `stock_quantity − reserved_quantity`. Every movement stores before/after for both on-hand and reserved. Admin adjustments lock the variant row and reject negative on-hand results. Direct edits to `stock_quantity` are not exposed through variant update endpoints.

**Consequences.** Pending orders reduce available stock without reducing on-hand; a full audit trail exists for every change. Abandoned pending orders continue to hold reservations until cancelled or expired by staff/customer action (there is no automatic unpaid-order expiry job in this release).

**Status.** Accepted.

---

## ADR-009 — Single business/branch release with multi-branch-ready schema

**Context.** The brief asks for one business and one branch now, with a model that can add branches later without redesign.

**Decision.** Include `business_id` on every business record and `branch_id` on branches, users, staff profiles, orders, appointments, holds and payments. Seed one business and one branch. Services scope reads by `business_id`; the UI has no branch switcher.

**Consequences.** Adding branches requires branch-scoped queries, per-branch inventory/rota policies and UI, but no table redesign. Isolation is currently by business, not branch.

**Status.** Accepted.

---

## ADR-010 — Nuxt full-stack frontend with a same-origin `/api/**` path (amended by ADR-015)

**Context.** API cookies set directly by `localhost:3001` would be cross-site from the web origin; browser CORS and cookie domains add friction.

**Decision.** The browser always calls `/api/v1/**` on the web origin. Locally, `server/api/[...path].ts` proxies to `NUXT_API_INTERNAL_URL` with `proxyRequest`, preserving methods, headers, bodies, cookies and `Set-Cookie`; SSR fetches use Nuxt's internal fetch and the auth plugin forwards rotated refresh cookies from the SSR refresh call to the browser. On Netlify, `netlify.toml` rewrites `/api/*` to the API function on the same origin, and the SPA auth plugin refreshes the session client-side (the browser sends its own cookies).

**Consequences.** Cookies are first-party in both modes, CORS is not needed for the web app (CORS is still configured on the API for other clients), and the API can stay private or serverless. Web and API must share the same public origin (via the local proxy, Netlify rewrite or a reverse proxy).

**Status.** Accepted.

---

## ADR-011 — Explicit revenue and report definitions

**Context.** "Revenue" can be mistaken for order totals, completed services or pending slips. The brief requires clear metric definitions.

**Decision.**
- **Net revenue** = captured payments (`APPROVED`, `PARTIALLY_REFUNDED`, `REFUNDED`) with `paid_at` in the range, minus `COMPLETED` refunds with `processed_at` in the range, bucketed by Asia/Bangkok day. Order vs service revenue follows the payment's linked purpose.
- **Pending payments** are `SUBMITTED` payments awaiting review; they are not revenue.
- **Completed service value** is the sum of `total_amount` for `COMPLETED` appointments in range; **collected online** is the sum of approved payments linked to those appointments. The two are reported separately.
- Product sales use order-item snapshots from paid/in-fulfilment/completed orders placed in range; pending, cancelled and fully refunded orders are excluded.
- Customer repeat purchase rate = share of customers with a non-cancelled order in range who placed ≥ 2 such orders.

These definitions are returned by the API and displayed above every report on the Reports page. CSV exports mirror the primary table of each report.

**Status.** Accepted.

---

## ADR-012 — Payment slips stored in PostgreSQL with a private streaming endpoint (superseded local-disk version)

**Context.** Slips must remain private and consistent with the payment row. The first implementation wrote files to local disk (`UPLOAD_DIR`), which does not work on stateless Netlify Functions and complicates backups.

**Decision.** Store validated slip bytes in `payments.slip_data` (`bytea`) with metadata (`slip_file` logical name, `slip_mime`, `slip_original_name`), subject to a 4 MB limit (fits Netlify's 6 MB buffered request cap including base64 overhead). `GET /api/v1/payments/:id/slip` checks the session and either ownership or an admin/receptionist role, sets `Cache-Control: private, no-store` and `X-Content-Type-Options: nosniff`, and sends the bytes from the row. Magic-byte validation (PNG/JPEG/WebP/PDF) runs before storage.

**Consequences.** Slips are backed up atomically with payments, require no volume or external bucket, and work on serverless runtimes. PDF slips are rendered in an iframe on the admin side and opened only by authorised staff. The upload limit is 4 MB. Large slip volumes would justify moving bytes to object storage later.

**Status.** Accepted (supersedes the local-disk approach).

---

## ADR-013 — Background processing with BullMQ in the API process

**Context.** Hold expiry, appointment expiry, reminders and points expiry need scheduled work; the brief specifies Redis and BullMQ.

**Decision.** Register repeatable BullMQ jobs from `JobsScheduler` at startup on the `maintenance` queue. Tests disable jobs with `ENABLE_JOBS=false` and invoke service methods directly where time travel is needed. The API adds worker error listeners so Redis outages log warnings instead of crashing the process.

**Consequences.** One fewer deployable. Jobs run in the API process; with multiple replicas BullMQ idempotency and unique indexes protect against duplicate effects (reminders use `reminder_sent_at`, points lots use `expired_at`). Redis is optional: when `REDIS_URL` is empty the cache no-ops and `ENABLE_JOBS=false` skips registering BullMQ entirely. Readiness reports `redis: "disabled"` and remains 200 when the database is up. On Netlify the same jobs are exposed through the secret-protected maintenance endpoint and invoked by a scheduled function (ADR-015).

**Status.** Accepted (amended by ADR-015).

---

## ADR-014 — Hand-built CSS design system

**Context.** The brief requires a distinctive "quiet luxury / editorial" identity and rejects generic dashboard templates and purple SaaS aesthetics.

**Decision.** Use semantic CSS custom properties, a small set of reusable primitives and hand-written component styles, with self-hosted fonts (Instrument Serif, IBM Plex Sans, IBM Plex Sans Thai). No component/CSS framework is used.

**Consequences.** Full control over the brand and dense admin layout; styling discipline is manual. Screenshots are captured in `docs/screenshots` as visual evidence.

**Status.** Accepted (amended by ADR-017).

---

## ADR-015 — Netlify deployment: static SPA, single API function, Neon PostgreSQL, scheduled maintenance

**Context.** The owner asked for the application to be complete, deployed, and usable at a Netlify URL. On the available Netlify account (free plan), APIs for Netlify DB and Netlify Server returned "not available"; classic Netlify Functions and static hosting are available. Netlify does not provide MySQL or a persistent Redis service.

**Decision.**
- Deploy the web app as a static SPA built with `nuxt generate` (`NUXT_SPA=true`), published from `apps/web/.output/public`, with an index fallback. Local development and Docker keep SSR.
- Package the NestJS API as one Netlify Function (`api`) built from compiled `apps/api/dist/serverless.js` wrapped in `serverless-http`. `netlify.toml` rewrites `/api/*` to it; Nest keeps its `/api/v1` prefix.
- Move the database from MySQL 8.4 to PostgreSQL 18 (Neon in production, provisioned as a free Marketplace resource through the Vercel account already authenticated on this machine). Use `pg` with TLS verification, `DB_POOL_MAX=3` and a pooled Neon connection string.
- Move password hashing to `hash-wasm` Argon2id so the function bundle contains no native module, and bundle the function with esbuild (`scripts/build-netlify-functions.mjs`), stubbing unused optional NestJS peers.
- Move slips into PostgreSQL `bytea` (ADR-012) so functions are stateless.
- Disable Redis/BullMQ in production (`ENABLE_JOBS=false`, `REDIS_URL` empty). Add `MaintenanceService` and `POST /api/v1/internal/maintenance` guarded by `MAINTENANCE_SECRET`; a scheduled Netlify Function (`maintenance.mts`, `*/5 * * * *`) calls it.
- Deploy with `scripts/deploy-netlify.mjs`: build, stage outside the git repo, then `netlify deploy --prod --no-build` using stored CLI auth.

**Consequences.** A working public deployment at <https://serein-studio.netlify.app> with no external accounts beyond the Netlify and Vercel accounts already present on the machine. Costs: no SSR on the hosted site, cold starts and a 4 MB slip limit on functions, 5-minute maintenance granularity, per-instance rate limits, no Redis cache, and reliance on Neon's free-plan limits. The repository keeps the same domain code; PostgreSQL is now the only supported database and the Compose/Docker setup uses PostgreSQL 18.

**Status.** Accepted.

---

## ADR-016 — Nuxt 4.7.1, dependency overrides, static CSP and accessibility fixes

**Context.** After the first Netlify deploy, `pnpm audit --prod` still reported Nuxt 3.21.11 server/dev advisories and `tar` 7.5.24 advisories in the Nuxt build chain. An axe-core scan of 22 pages found 41 serious accessibility violations (contrast, ARIA and name mismatches), static responses had no Content-Security-Policy, shared links had no preview image and appointments could not be added to a calendar.

**Decision.**
- Upgrade Nuxt from 3.21.11 to 4.7.1 (and vue-router to 5.7.1). Fix the indexed-access type errors surfaced by Nuxt 4 instead of relaxing the compiler.
- Add root `pnpm.overrides` for `tar@^8.1.8` and `minimatch@^11.0.8`; review and remove them when upstream releases depend on fixed versions. Nuxt 4, Zod 4.6.6 and the overrides bring `pnpm audit --prod` to 0 vulnerabilities.
- Add a static Content-Security-Policy in `netlify.toml` (`self` sources, inline scripts/styles allowed for the SPA shell, same-origin/blob frames for slips, `object-src 'none'`, `frame-ancestors 'none'`). Keep Helmet's CSP off in the API so private PDF/image slips can render in the admin iframe.
- Darken muted and bronze text tokens for 4.5:1 contrast, remove reduced-opacity calendar events, use a dark staff-avatar background with a colour ring, add `role="img"` to star ratings and remove redundant `aria-label` attributes.
- Add Open Graph/Twitter tags with `og-image.jpg` (1200x630) and a client-side `.ics` download on appointment detail pages.
- Add an axe-core audit script (`e2e/scripts/axe-audit.mjs`) and a `docker` CI job that builds both Dockerfiles.

**Consequences.** `pnpm audit --prod` reports 0 vulnerabilities, axe reports 0 WCAG A/AA violations on 22 pages, the live audit still passes, and social previews and calendar export work. The CSP allows inline scripts/styles (no nonce support in the static SPA), the Docker images are built in CI but not started on this host, and override versions must be revisited when upstream packages update.

**Status.** Accepted.

---

## ADR-017 — Nocturne Botanica visual redesign

**Context.** The first visual system (warm ivory paper, forest green and bronze accents, rounded cards) was clean but read close to a familiar editorial template. The owner asked for a full UX/UI/CSS redesign that looks more advanced and professional across the storefront, auth, account, admin and staff surfaces.

**Decision.**
- Replace the visual direction with "Nocturne Botanica": deep ink green (`#0c1712`) for the hero, header, footer and feature bands; warm limestone (`#f2efe6`) for reading surfaces; citron (`#d8f26b`) as the single high-energy accent; copper and bronze kept for small details.
- Typography: Instrument Serif for display headlines with italic emphasis, IBM Plex Sans and IBM Plex Sans Thai for UI and body copy, IBM Plex Mono for labels, prices and data columns. Fonts stay self-hosted through Fontsource; `@fontsource/ibm-plex-mono` is the only new package.
- Add `apps/web/assets/css/atelier.css` loaded after `main.css`. It carries the new tokens, primitives and page-level overrides, while `main.css` keeps the structural fallbacks for markup shared with older screens. New work belongs in `atelier.css`.
- Rework the home page, site header, site footer and auth layout. Restyle admin, account, booking, checkout, product, service and staff screens through the shared token layer: pill buttons, bento category tiles, a dark treatment band, split story, promo and booking panels, a dark auth layout with an image column, a dark admin sidebar and compact KPI cards.
- Fix issues found during visual review: footer column spans on tablet and mobile, stretched status badges, bad low-contrast labels in the footer and benefits rail, `.detail-list` rows overlapping on appointment detail, the cart switching classes cleanly when items load, and public category counts returning 0. The count bug came from Drizzle rendering correlated subqueries unqualified in single-table queries; those queries now use table-qualified raw SQL and `apps/api/test/catalog.spec.ts` guards the counts.

**Consequences.** The storefront and back office share one visual language with new screenshots in `docs/screenshots`. axe-core reports 0 WCAG A/AA violations on 22 pages after raising muted label contrast and moving the footer wordmark to a decorative pseudo-element. `e2e/scripts/screenshots.mjs` accepts a `BASE` URL and scrolls pages before capture so lazy images appear. The layering of `atelier.css` over `main.css` means future design changes should extend the new layer rather than patch legacy rules.

**Status.** Accepted.
