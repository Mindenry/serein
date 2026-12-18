# Product

<!-- impeccable:product-schema 1 -->

> Captured 18 December 2026 from repository evidence at the owner's direction ("ทำได้เลยไม่ต้องรอสั่ง"). No interview round was run: every fact below is repository-derived and not yet owner-confirmed, and genuinely open decisions are listed under **Capabilities and Constraints**.

## Platform

web

## Users

- **Prospective guest** (Bangkok, mobile-first): comparing treatments and products, wants prices, availability and a trustworthy way to book without calling the studio.
- **Returning customer**: reschedule or cancel, upload a deposit slip, repurchase products, use points and coupons.
- **Front desk / manager / owner**: run the studio day — calendar, slip review, orders, stock, rota, promotions, membership, reports — in one place instead of spreadsheets.
- **Practitioner**: own upcoming appointments and weekly rota in a dedicated staff portal.
- **Engineer / operator**: run, migrate, seed, test, deploy and back up the platform from the repository.

## Product Purpose

SEREIN is a single-studio beauty and wellness platform: public storefront and booking, customer accounts, and a back office that lets one Bangkok studio run bookings, shop orders, stock, deposits, refunds and reports without spreadsheets. Success means online booking is trustworthy (one slot can only be held or booked once, even under concurrency), money and permissions stay correct on the server, and a small team needs no other tool.

## Positioning

**Hold-then-confirm booking with staff-approved payments.** A guest holds a slot for ten minutes, books with a deposit, and no customer action ever marks a payment as paid — approval is a staff act, mirroring how a Thai studio actually handles bank-transfer slips. The browser never decides prices, discounts, stock or access. This mechanism, paired with an honest sandbox label on every payment surface, is what a neighbouring booking tool could not truthfully copy.

## Operating Context

- pnpm + Turborepo monorepo: Nuxt 4 storefront and back office (`apps/web`), NestJS API (`apps/api`), shared packages (`packages/shared`, `packages/types`, `packages/config`).
- PostgreSQL 18 with Drizzle migrations; optional Redis + BullMQ (jobs degrade to a secret-protected maintenance endpoint when Redis is absent).
- Timezone `Asia/Bangkok`, currency THB, single branch (schema carries `business_id` / `branch_id` for a future second location).
- Hosted as static SPA + Netlify Functions at <https://serein-studio.netlify.app>; local development runs SSR against a local API.
- Documentation set lives in `docs/` (architecture, database, API, testing, security, operations, product).
- Demo mode is an operating state, not a placeholder: sandbox payments, in-app notifications only, deterministic seed, demo accounts in `docs/operations/DEMO_ACCOUNTS.md`.

## Capabilities and Constraints

**Confirmed capabilities:** five-step booking wizard with server-side availability, 10-minute holds and deposit flow; product checkout with stock reservation; slip upload and staff review; partial/full refunds with audit; coupons; membership points and rewards catalogue; six-role permission matrix with server-side enforcement; reports with CSV export; audit log; customer reviews with purchase/visit gating and staff moderation; command palette search; JSON-LD structured data; installable PWA shell; WCAG-targeted UI.

**Confirmed constraints:**

- No email, SMS or push delivery — notifications are in-app only; forgotten passwords need an administrator.
- No live payment gateway — `SandboxPaymentProvider` only; real integration is the first launch-blocking item.
- English UI only for now (Thai font stack is bundled; Thai strings are an open item).
- Single-branch UI; multi-branch operations deferred.
- Rate limits are in-memory per process; no tax/VAT engine.

**Open decisions (from the product owner's open questions):** which payment gateway first; deposits as fixed amounts vs a percentage; VAT treatment on prices; which notification channel is mandatory at launch; whether a second branch opens within twelve months.

## Brand Commitments

- **Name:** SEREIN, kept as the wordmark everywhere.
- **Voice:** calm, plain, specific English. No hype words, no exclamation marks in interface text; labels say what they do.
- **Honesty as brand:** every sandbox surface is labelled (`DEMO / SANDBOX` in API, UI, QR payload and audit records; "Demonstration build" in the footer). Synthetic demo content (testimonials, seeded reviews) is explicitly labelled as sample data and must stay labelled.

## Evidence on Hand

- `docs/screenshots/` — 32 captured pages including the admin back office (Dec 2026).
- `docs/testing/TEST_RESULTS.md` and `docs/testing/LIVE_AUDIT.md` — executed verification: lint/typecheck/build green, 6/6 test tasks (shared 7, web 5, API 52, Playwright 4), axe 23 pages with 0 violations.
- `docs/product/REQUIREMENTS.md` — full FR/NFR matrix with statuses.
- Deterministic seed data and demo accounts for every role.
- **Absent on purpose:** real customer reviews, real testimonials, press, usage metrics. Future work must not fabricate them; seeded rows stay labelled synthetic.

## Product Principles

1. **The server is the truth.** Prices, discounts, stock, eligibility and permissions are decided server-side, always.
2. **Hold then confirm; approval is a staff act.** No customer action marks a payment paid.
3. **Value follows completion.** Points are earned on completed orders and services and reversed on refunds.
4. **Honest sandbox.** Say what is demo, what is real, and what is missing — in the product and in the docs.
5. **Ship it so the next engineer can run it.** Deterministic seed, documented decisions, tests that fail for the right reason.

## Accessibility & Inclusion

- Target: WCAG 2.2 AA. Automated axe-core scan is clean (23 pages, 0 A/AA violations, December 2026); no manual screen-reader or keyboard pass has been run yet.
- Thai script renders through the bundled IBM Plex Sans Thai stack even though interface strings are English-only today.
