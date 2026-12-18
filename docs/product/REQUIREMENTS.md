# SEREIN Product Requirements

This document records what SEREIN was asked to be, what the delivered build does, and what remains before it could take real money and real bookings. Status labels describe this repository as of 18 December 2026.

## Product overview

SEREIN is a single-studio beauty and wellness business platform. One deployable product serves three audiences on one brand:

- **Customers** browse treatments and products, book appointments with a chosen practitioner, pay a deposit or pay for an order (sandbox), track appointments and orders, join a points-based membership, and redeem rewards.
- **Front-desk and management staff** run the studio day to day: calendar, appointments, payments and slip review, orders, inventory, catalogue, staff rota, promotions, membership, customers, content, settings and reports.
- **Practitioners** use a dedicated staff portal for their own appointments and rota.

The first release targets one branch with a schema prepared for more. It runs as a pnpm + Turborepo monorepo: Nuxt 4 storefront and back-office, NestJS API, PostgreSQL 18 (Neon in the hosted deployment) with Drizzle migrations, and optional Redis with BullMQ jobs. It is live at <https://serein-studio.netlify.app> as a static SPA plus Netlify Functions; the original MySQL 8.4 requirement was changed to PostgreSQL 18 during the Netlify deployment because Netlify could not host MySQL (recorded in ADR-015).

The visual direction is Nocturne Botanica (ADR-017): deep ink green for the hero, header, footer and feature bands, warm limestone reading surfaces, citron as the single accent, and copper for small details. Display headlines use Instrument Serif, UI and body copy use IBM Plex Sans and IBM Plex Sans Thai, and labels, prices and data use IBM Plex Mono. Public pages and admin screens share tokens but use different layouts. The accessibility target is WCAG 2.2 AA.

## Goals

1. Make online booking trustworthy: one slot can only be held or booked once, even under concurrent requests, and payment state changes only through staff review.
2. Give a small studio one place to run bookings, shop orders, stock, deposits, refunds and reports without spreadsheets.
3. Keep money and permissions correct on the server. The browser never decides prices, discounts, stock or access.
4. Ship a codebase another engineer can run, test and extend, with honest documentation of what is sandboxed.

## Non-goals for this release

- Live payment processing, real PromptPay EMVCo payloads or card acquiring.
- Email, SMS or push delivery providers.
- Multi-branch switching in the UI, franchise setup or cross-branch reporting screens.
- Native mobile apps.
- POS terminals, shipping carrier integrations, live tracking, gift cards, tax/VAT engine or invoicing.
- Thai localization of interface strings (Thai fonts are bundled and the font stack supports Thai text).
- Marketing automation, SEO content management or a page builder.

## Personas

| Persona | Primary needs | Where they work |
| --- | --- | --- |
| Prospective customer | Understand treatments and products, see prices and availability, book without a phone call | Public pages |
| Returning customer | Reschedule or cancel, upload a deposit slip, repurchase products, use points and coupons | Account area |
| Receptionist | Check the day's calendar, confirm a customer's slip, reschedule or cancel an appointment, process an online order, triage contact messages | Admin |
| Manager | Manage catalogue, stock, staff rota and promotions; answer contact messages; pull revenue and performance reports | Admin |
| Owner | Same as manager plus settings, audit log and full oversight | Admin |
| Practitioner | See own upcoming appointments, check in and complete a service, request leave, review weekly rota | Staff portal |
| Engineer / operator | Run locally, migrate and seed deterministically, understand decisions, deploy and back up | Repository and docs |

## Functional requirements

Status values: **Done** means implemented and exercised by tests or a verified manual pass; **Partial** means a scoped version works and the gap is stated; **Not started** means out of this release.

### Storefront and catalogue

| ID | Requirement | Status | Notes |
| --- | --- | --- | --- |
| FR-01 | Public pages for home, about, services, service detail, shop, product detail, promotions, locations, contact, policies, login, register, error | Done | Pages read from the database; screenshots in `docs/screenshots/`. |
| FR-02 | Catalogue with categories, search, filter, sort, pagination and stock status | Done | 5 service categories / 12 services; 5 product categories / 28 products / 30 variants in seed. |
| FR-03 | Product variants with their own SKU, price, stock and low-stock threshold | Done | Variant selection is required before adding to cart. |
| FR-04 | Cart persists in the browser and server re-prices every line at quote and checkout | Done | `localStorage` cart; quote endpoint; no client prices are posted. |
| FR-05 | Contact form with rate limit and admin inbox | Done | Stored as contact message; admin and reception can mark messages new, read or archived. Replies happen outside the platform. |
| FR-06 | SEO titles and descriptions per page | Partial | Set through Nuxt head per route; static shell includes Open Graph/Twitter tags with a 1200x630 `og-image.jpg`; `robots.txt` and a 48-URL `sitemap.xml` are served with the correct content types. JSON-LD is now emitted: `BeautySalon` and `WebSite` on every storefront page, `Product` with `Offer` and `AggregateRating` on product pages, `Service` on treatment pages, and `BreadcrumbList` on both. On the hosted static SPA, page-specific meta tags are applied client-side and unknown routes return a soft 404 (HTTP 200). |
| FR-07 | Command palette search (Ctrl/⌘K) | Done | Header trigger plus keyboard shortcut opens a dialog over treatments, products and pages fetched from the existing public endpoints; arrow keys, Enter and Escape, focus restored to the trigger. Covered by `e2e/tests/storefront-tools.spec.ts`. |
| FR-08 | Installable web app shell | Done | `manifest.webmanifest` with rendered icons, `offline.html` fallback and a production-only service worker (network-first navigations, cache-first hashed assets, `/api/` and private account routes never cached). |

### Booking engine

| ID | Requirement | Status | Notes |
| --- | --- | --- | --- |
| FR-10 | Treatment → practitioner (or any available) → date and time → review → confirm | Done | Five-step wizard; availability computed server-side. |
| FR-11 | Availability derives from weekly rota, breaks, approved leave, existing appointments, service buffer, active holds and duration | Done | Buffer is set per service (10 to 30 minutes in the seed). |
| FR-12 | A slot cannot be double-booked or double-held under concurrent requests | Done | Staff row `FOR UPDATE` plus `READ COMMITTED` revalidation inside the transaction; automated test asserts `[201, 409]`. |
| FR-13 | 10-minute hold, consumed on appointment creation, expired unconsumed | Done | Cleanup runs through BullMQ when Redis and `ENABLE_JOBS=true`, or through the scheduled Netlify maintenance function calling `POST /api/v1/internal/maintenance` every 5 minutes. Availability already ignores expired holds immediately. Hold duration is capped at 10 minutes. |
| FR-14 | Idempotency for hold creation and checkout submission | Done | Client sends an idempotency key; repeated submissions return the original result. |
| FR-15 | Pending-payment appointment expires after a configurable window unless a slip is awaiting review | Done | Default window 30 minutes; a `SUBMITTED` slip blocks expiry; rejection extends the window. Expiry runs every minute via BullMQ locally or within 5 minutes via the scheduled Netlify function. |
| FR-16 | Customer reschedule and cancel with server revalidation | Done | Upcoming appointments only; reschedule rechecks availability under the same locking discipline. |
| FR-17 | Admin roles can reschedule or cancel appointments; staff and receptionists can check in, start, complete or mark no-show | Done | Status transitions are validated in the service. Staff self-service check-in/start/complete is on `/staff`; there is no admin-side create-booking form. |
| FR-18 | Deposit and remaining balance shown on booking; remaining balance collected at the studio | Done | Balance is marked settled offline on completion; no online balance payment flow. Active appointments can be exported as an `.ics` calendar file from the appointment page. |

### Payments, slips and refunds

| ID | Requirement | Status | Notes |
| --- | --- | --- | --- |
| FR-20 | Payment provider abstraction with a clearly labelled sandbox implementation | Done | `PaymentProvider` interface; only `SandboxPaymentProvider` exists. `DEMO / SANDBOX` appears in API, UI, QR payload and audit records. |
| FR-21 | PromptPay QR, bank transfer and card methods for demo purposes | Done | PromptPay payload is a demo string, not an EMVCo payload. |
| FR-22 | Slip upload for bank transfer and PromptPay, private to the customer and authorised staff | Done | PNG/JPEG/WebP/PDF checked by magic bytes, max 4 MB, stored in PostgreSQL `payments.slip_data` (`bytea`) with a random logical name, streamed through an authorised endpoint. Works on stateless Netlify Functions. |
| FR-23 | Staff approve or reject submitted slips; rejection allows resubmission | Done | Approval allowed only from `SUBMITTED`; every transition written to `payment_audit_logs`. |
| FR-24 | Payment references are unique; duplicate transfer references are rejected | Done | Unique index on transfer reference plus service check. |
| FR-25 | Payment approval is the only path that confirms a deposit appointment or marks an order paid | Done | Creating an appointment from a hold leaves it pending payment until approval. |
| FR-26 | Partial and full refunds with over-refund guard and audit trail | Done | Partial refund leaves the appointment active; full refund cancels upcoming appointments and reverses points for orders. |
| FR-27 | Seller-side payment list, filters and review drawer | Done | `/admin/payments`. |
| FR-28 | Real payment gateway integration | Not started | See remaining work. |

### Orders, inventory and promotions

| ID | Requirement | Status | Notes |
| --- | --- | --- | --- |
| FR-30 | Checkout for authenticated customers with saved or new address and delivery or store pickup | Done | Order snapshots item names and prices; shipping threshold and fee are computed server-side. |
| FR-31 | Order status lifecycle with history, cancellation of unpaid orders and stock release | Done | Transitions validated; release writes `RELEASED` movement. |
| FR-32 | Stock reserved on order placement and committed on payment approval; negative on-hand blocked | Done | `RESERVED` → `SALE_OUT` on approval, `RELEASED` on cancellation. |
| FR-33 | Inventory movements for purchase, sale, return, adjustment and reservation | Done | Admin stock adjustments require a reason; no negative on-hand. |
| FR-34 | Coupons: percentage or fixed, minimum spend, maximum discount, scope by product or service or specific item, date window, total and per-customer limits, member-only | Done | Redemption checked under a coupon row lock. Reward coupons are single-use. |
| FR-35 | Admin product, variant, category, service, inventory and supplier management | Done | Supplier records exist and can be attached to purchase movements. |
| FR-36 | Testimonials managed by staff and shown on public pages | Done | Admin creates, edits, publishes or deletes testimonials. Customer-submitted reviews now exist: creation requires a completed order (product) or completed appointment (treatment), lands in `PENDING`, and only `APPROVED` rows are public. Moderation lives at `/admin/reviews` under `settings:read`; public summaries feed `AggregateRating`. |

### Accounts, membership and loyalty

| ID | Requirement | Status | Notes |
| --- | --- | --- | --- |
| FR-40 | Register, sign in, sign out, sign out everywhere, change password | Done | Argon2id via `hash-wasm` (WebAssembly, standard PHC hashes); access JWT in httpOnly cookie; rotating hashed refresh token with reuse detection. Existing node-argon2 seed hashes verify unchanged. |
| FR-41 | Profile, addresses, notifications and activity history | Done | In-app notifications only. |
| FR-42 | Points earned on completed orders and services; tier by lifetime points | Done | Member, Silver at 500 and Gold at 1500 lifetime points (fixed thresholds in shared constants); earn rate is configurable (default 1 point per THB 100). |
| FR-43 | Points ledger with expiry job and duplicate-earn protection | Done | Unique `(order_id, type)` index; expiry job runs through BullMQ. |
| FR-44 | Reward catalogue and redemption to a single-use coupon | Done | Row-locked redemption; unused reward coupon restored when an unpaid linked order or appointment is cancelled. |
| FR-45 | Refund of a completed order reverses its points | Done | Refund records an audit entry and a negative points ledger entry. |
| FR-46 | Self-service password reset and email verification | Done | `POST /auth/forgot-password` issues a 30-minute single-use link (hash only stored); `POST /auth/reset-password` sets the new password, verifies the email and revokes every session; registration issues a 24-hour verification link with `POST /auth/verify-email` and an authenticated resend. When `RESEND_API_KEY` + `MAIL_FROM` are configured the link is emailed through Resend; otherwise the app runs in demo mode and returns the link in the response, clearly labelled in the UI. Existing accounts are treated as verified by migration `0002`. |

### Staff, admin, settings and reports

| ID | Requirement | Status | Notes |
| --- | --- | --- | --- |
| FR-50 | Six roles with backend permission enforcement and a single role matrix | Done | `SUPER_ADMIN`, `OWNER`, `MANAGER`, `RECEPTIONIST`, `STAFF`, `CUSTOMER`; matrix in `packages/shared/src/permissions.ts`. |
| FR-51 | Separate admin layout and staff portal | Done | `STAFF` has no admin dashboard permission and lands on `/staff`. |
| FR-52 | Weekly calendar, appointment list and order list with status filters and drawers | Done | Calendar is week view in business timezone. |
| FR-53 | Staff profiles, assigned services, bookable flag, weekly rota, breaks, leave and blocked time | Done | Staff can submit leave requests; managers approve. |
| FR-54 | Settings for business info, booking rules, membership earn rules, payment window and testimonials | Done | Public business info cached in Redis when configured and invalidated on update; in the hosted deployment without Redis it is read from PostgreSQL. |
| FR-55 | Reports by date range: revenue, product sales, service sales, staff performance, appointments, customers, inventory, each exportable as CSV | Done | Net revenue is captured payments approved in range minus completed refunds processed in range. Completed service value is reported separately. Definitions appear on screen and in the API response. |
| FR-56 | Dashboard metrics from the database with empty states | Done | No hard-coded numbers. |
| FR-57 | Audit log for sensitive actions | Done | Sign-in events, admin changes, payment transitions, refunds and settings updates. |
| FR-58 | Multi-branch management UI | Partial | Schema carries `business_id` and `branch_id`; UI manages one business and one branch. |

### Platform, operations and documentation

| ID | Requirement | Status | Notes |
| --- | --- | --- | --- |
| FR-60 | TypeScript monorepo with shared schemas and types | Done | `@serein/shared`, `@serein/types`, `@serein/config`. |
| FR-61 | Relational schema with migrations, decimal money, UTC timestamps and business timezone | Done | PostgreSQL 18 (originally MySQL 8.4; ported for Netlify hosting), 39 tables, migration `0000_true_nightmare.sql`, `decimal(12,2)` money, `timestamptz(3)`, `jsonb`, `bytea`, `Asia/Bangkok` for display and scheduling. |
| FR-62 | Optional Redis cache and BullMQ maintenance jobs, with serverless fallback | Done | Public info cache and four repeatable jobs when Redis is configured; `ENABLE_JOBS=false` skips BullMQ and the secret-protected `POST /api/v1/internal/maintenance` endpoint plus a scheduled Netlify Function cover hold cleanup, appointment expiry, reminders and loyalty expiry. |
| FR-63 | Deterministic seed and guarded destructive reset | Done | Fixed IDs and relative dates; reset requires `--yes` and refuses production. On Neon the seed was restored from a local dump. |
| FR-64 | Structured logging, validation, rate limiting, Helmet, CORS allow-list, consistent error envelope | Done | See `docs/security/SECURITY_CHECKLIST.md`. Rate limits are in-memory per process/function instance. |
| FR-65 | Netlify deployment | Done | Live at <https://serein-studio.netlify.app>: static SPA, single API function on `/api/*`, scheduled maintenance function (runs observed in logs every 5 minutes), Neon PostgreSQL via Vercel Marketplace; Netlify badge disabled; static CSP plus `application/manifest+json` for `/manifest.webmanifest`; redeployed 18 December 2026 with migration `0001` (reviews) and six synthetic demo reviews — full E2E last run 15 December (2/2), smoke 13/13, live audit (51 pages, 48 checks, 63 links; only the low SPA soft-404 note), deployed command-palette spec 2/2 and axe scan (23 pages, 0 violations) passed on the 18 December deploy. |
| FR-66 | Dockerfiles, Compose and GitHub Actions workflow | Partial | Postgres-based Dockerfiles and Compose (`config` valid) are provided; GitHub Actions runs `verify` (PostgreSQL/Redis services, builds, lint, typecheck, 47 tests including E2E) and `docker` (builds API and web images) jobs and passes. Containers were not started on the local Windows host (Docker Desktop unavailable) and Compose `full` runtime is not exercised in CI. |
| FR-67 | OpenAPI documentation | Partial | Swagger UI/JSON at `/api/docs` locally and in Docker; disabled in the serverless bundle (`API_DOCS=false`). |
| FR-68 | Required documentation set and screenshots | Done | README plus docs for architecture, decisions, database, ERD, API, testing, security, operations and product. |

## Non-functional requirements

| ID | Requirement | Status | Evidence or gap |
| --- | --- | --- | --- |
| NFR-01 | Booking and payment integrity under concurrency | Done | Staff and coupon row locks, `READ COMMITTED` revalidation; concurrency tests in `apps/api/test/booking.spec.ts`. |
| NFR-02 | Server is the source of truth for prices, discounts, stock and permissions | Done | Quote and checkout recompute lines; permission guards on every protected route. |
| NFR-03 | Security baseline for a customer-facing app | Partial | Argon2id (WASM), short access tokens, refresh rotation with reuse detection, CSRF double submit, httpOnly Secure cookies on Netlify, Helmet, validation, rate limits, private slips in PostgreSQL, TLS-verified Neon connection, secret-protected maintenance endpoint, static CSP, dependency audit 0 vulnerabilities with a CI gate (`pnpm audit --prod --audit-level high`), audit log. Missing: MFA, shared rate-limit store, malware scanning, independent penetration test, automated secret scanning. |
| NFR-04 | WCAG 2.2 AA accessibility target | Partial | Semantic landmarks, skip link, visible focus, labelled forms, keyboard-operable dialogs and wizard, contrast-fixed palette. Automated axe-core scan (WCAG 2.0/2.1/2.2 A/AA) reports 0 violations on 26 pages; no manual screen-reader or keyboard pass yet. |
| NFR-05 | Responsive layout from small phone to desktop | Done | Screenshots include a 390 px home view; public, account, admin and staff views adapt. |
| NFR-06 | Performance suitable for a single studio | Partial | Indexed queries, Redis caching when configured, Nuxt SSR locally and a CDN-hosted SPA on Netlify. Serverless cold starts of roughly 1–3 seconds were observed. A read-only load test of 200 requests at concurrency 8 returned 200/200 (live p50 350 ms, p95 751 ms warm / 1.59 s cold; local baseline p95 68 ms); no sustained soak test or formal performance budget yet. |
| NFR-07 | Observability | Partial | Structured JSON request logs (Netlify function logs in production) and health/readiness endpoints. No metrics, tracing or alerting. |
| NFR-08 | Scaling and hosting limits | Partial | In-memory rate limits and per-instance DB pool (`DB_POOL_MAX=3`) on Netlify Functions; slips are shared in PostgreSQL; Netlify's 6 MB function payload caps slip uploads at 4 MB; Neon free plan. Horizontal scaling needs shared rate limits and a paid database plan. |
| NFR-09 | Reproducible local development | Done | pnpm scripts, `.env.example`, PostgreSQL migrations, deterministic seed, Compose file, deploy script and documented commands. |
| NFR-10 | Test coverage of critical flows | Done | 75 passing tests locally (7 shared, 5 web, 57 API, 6 Playwright), plus deployed checks: 13/13 smoke, live audit (51 pages, 48 checks, 64 links), axe scan (26 pages, 0 violations), deployed command-palette spec 2/2 and an auth-recovery probe; the two mutating remote journeys last passed 2/2 on 15 December 2026. No coverage threshold is enforced. |

## Key product decisions

- **Hold then confirm.** A booking creates a 10-minute hold, then an appointment awaiting deposit. A slip awaiting review prevents expiry so a customer is not penalised while staff are away from the desk.
- **Approval is a staff act.** No customer action marks a payment as paid. This mirrors how bank-transfer slips work in a Thai studio and keeps the audit trail simple.
- **Points follow completed value.** Points are awarded on completion and reversed on refund; unpaid or cancelled orders earn nothing.
- **Refund scope.** Partial refunds adjust money and records only. Full refunds also cancel upcoming appointments and reverse points.
- **Two revenue numbers.** Cash collected online (net revenue) and completed service value are reported separately because most treatment balances are settled at the studio and never pass through the platform.

## Assumptions and risks

- The demo assumes baht pricing with no tax engine. If VAT registration is required, prices and reports need a tax treatment decision before launch.
- Deposit and balance rules are per service. A studio that wants a fixed deposit percentage across all services would need a small settings addition.
- Slip review assumes a receptionist watches the review queue during opening hours. There is no push alert for new slips beyond the admin list.
- In-memory rate limits reset on restart and do not coordinate across instances.
- The sandbox provider proves the workflow and state machine, not the suitability of any specific gateway. Provider fees, settlement timing and refund APIs will shape the real integration.

## Remaining work before commercial launch

Ordered by launch risk. Each item is outside the delivered sandbox build.

1. **Real payment provider.** Implement a second `PaymentProvider` with a live gateway or bank verification service, webhooks with signature checks and replay protection, settlement reconciliation, provider refunds and secrets management. Remove or disable sandbox routes in production.
2. **Production infrastructure and database plan.** The Netlify deployment currently uses a Neon free-plan database and Netlify's free tier. Move `DATABASE_URL` to a paid PostgreSQL plan with guaranteed backups/PITR and higher connection limits, review Netlify function quotas, build and run the Docker images as an alternative host, serve the web app from a custom domain, use shared/Redis-backed rate limiting and a separate worker if BullMQ is needed, and rotate the production JWT, maintenance and database secrets before real use.
3. **Transactional notifications.** Booking confirmation, payment approval or rejection, appointment reminders and refund notices are still in-app only. Self-service password reset and email verification now exist (single-use hashed links, emailed through Resend when `RESEND_API_KEY` and `MAIL_FROM` are set; in demo mode the labelled UI returns the link). Wire the same provider for booking and order notifications, and add SMS if required.
4. **Accessibility and browser verification.** Automated axe-core scanning is clean (0 WCAG A/AA violations on 26 pages); run a manual keyboard, zoom and screen-reader pass on the booking wizard, payment drawer, calendar and checkout, then add axe to CI against running preview servers.
5. **Security review.** Independent penetration test, automated secret scanning in CI, CSRF and cookie review against a custom production domain, and an incident runbook. CSP is in place on static responses; `pnpm audit --prod --audit-level high` runs in CI and reports 0 vulnerabilities (overrides for tar, minimatch and semver need periodic review). Use shared rate-limit storage before scaling.
6. **Backup and restore rehearsal.** A logical dump of the hosted Neon database was restored into a fresh local database and verified on 18 December 2026: dump 30.2 s / 902 KB, restore 0.24 s, 40 tables / 475 columns / row counts matched (`docs/operations/BACKUP_RESTORE.md`). Still needed: a scheduled backup job, encryption/off-site storage, and a Neon-branch restore drill for a production-scale RTO.
7. **Observability and load.** Error tracking, request metrics, alerting for failed jobs and payment mismatch, and a load test on availability and checkout endpoints.
8. **Business content and legal pages.** Replace synthetic testimonials, policies, contact details and staff profiles. Confirm consumer-law requirements for deposits, cancellations and refunds.
9. **Tax and accounting.** Decide VAT handling, receipts and invoice numbering, and how offline balances are recorded if revenue reporting must reconcile with accounting.
10. **Localization.** Thai interface strings for customers and staff if the studio serves Thai-speaking clients. The font stack already supports Thai.
11. **Multi-branch operations.** Add branch selection, staff and inventory scoping per branch and consolidated reporting once a second location exists.
12. **Release automation.** CI now builds both Docker images and passes tests; it does not start the Compose stack, push images to a registry or deploy. Add an image publish/Compose smoke job if Docker is a deployment target, make the workflow a required check on `main`, and connect Netlify's Git integration or a deploy hook so pushes replace the manual `pnpm deploy:netlify` step.

## Confidence and open questions

Confidence that the listed functional requirements behave as described is high: each Done item is backed by the automated suite, a verified manual pass, the deployed-site E2E run, or a combination, with evidence in [TEST_RESULTS.md](../testing/TEST_RESULTS.md). Confidence about commercial readiness is moderate to low until items 1 to 4 above are complete.

Open questions for the product owner:

- Which payment gateway or bank verification service should the first live provider integrate, and does the studio want to keep slip review for bank transfers?
- Should deposits be per service as now, or a percentage of service price set once in settings?
- Is VAT applicable to prices and deposits, and should prices display inclusive or exclusive of tax?
- Which notifications are mandatory at launch, and which channel does the studio prefer for reminders?
- Will a second branch open within twelve months, which decides whether branch selection moves ahead of other remaining work?
