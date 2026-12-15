# Architecture Decision Records

Format: **Context → Decision → Consequences → Status**. All records are `Accepted` for the first release unless noted.

---

## ADR-001 — Modular monolith with NestJS and Nuxt

**Context.** The platform has tightly coupled financial and scheduling invariants, a single team-sized codebase and one initial branch. Microservices would introduce distributed transactions and operational overhead without a current benefit.

**Decision.** Build one NestJS API with domain modules and one Nuxt 3 application, organised as a pnpm/Turborepo monorepo. Shared pure logic and Zod schemas live in `@serein/shared`.

**Consequences.** One database transaction can cover payment approval, inventory, appointment state and audit logs. Modules are separated by folder and dependency direction, not network boundaries; discipline is required to avoid cross-module reach-through (services read other modules' tables directly only in the few places documented in code, e.g. payments applying order/appointment effects).

**Status.** Accepted.

---

## ADR-002 — MySQL 8.4 with Drizzle SQL migrations; money as decimal + integer satang

**Context.** The brief requires MySQL 8, decimal monetary types, no floating-point arithmetic and migration-based schema control.

**Decision.** Use `DECIMAL(12,2)` columns for all money, returned as strings by mysql2. Convert to integer satang via `toMinor` for every calculation. Percentages are stored as `DECIMAL(12,2)` and converted to basis points before multiplication. The API never trusts client-supplied prices; totals are always recomputed. Schema changes use `drizzle-kit generate` SQL migrations, applied by `drizzle-orm/mysql2/migrator`.

**Consequences.** No floating-point drift in totals, discounts, refunds or points. `toMinor(number)` rejects values with binary drift or more than two decimals. Drizzle never auto-pushes schema in production.

**Status.** Accepted.

---

## ADR-003 — Static role → permission matrix in `@serein/shared` instead of dynamic RBAC tables

**Context.** Six fixed roles exist (SUPER_ADMIN, OWNER, MANAGER, RECEPTIONIST, STAFF, CUSTOMER). The brief asks for roles and permissions and backend enforcement. A dynamic role/permission editor was not requested and would add a second source of truth for authorization.

**Decision.** Store `users.role` as a MySQL enum, keep the permission catalogue and grants in `packages/shared/src/permissions.ts`, and enforce with `@Roles(...)` / `@RequirePermissions(...)` guards on every protected handler. The UI mirrors the same matrix to hide unavailable actions.

**Consequences.** Authorization is explicit, testable and identical on both sides. Changing access rules requires a code change and deployment (no admin UI for roles). STAFF deliberately has no admin-dashboard permission and uses `/staff`.

**Status.** Accepted.

---

## ADR-004 — Booking concurrency: staff-row lock + READ COMMITTED revalidation

**Context.** MySQL has no exclusion constraint over time ranges. Two customers must never hold or book overlapping time for the same practitioner. A first implementation used `SELECT … FOR UPDATE` on the staff row with the default `REPEATABLE READ`, but consistent reads inside the waiting transaction kept their earlier snapshot and did not see the winner's hold — the concurrency test caught two successful holds.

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
- Argon2id hashes; generic invalid-credential error with a dummy verify for unknown emails.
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

## ADR-010 — Nuxt full-stack frontend with an internal `/api/**` proxy

**Context.** API cookies set directly by `localhost:3001` would still be first-party for `localhost` in development but cross-site in a split-domain production deployment; browser CORS and cookie domains add friction.

**Decision.** The browser always calls `/api/v1/**` on the Nuxt origin. `server/api/[...path].ts` proxies to `NUXT_API_INTERNAL_URL` with `proxyRequest`, preserving methods, headers, bodies, cookies and `Set-Cookie`. SSR fetches use Nuxt's internal fetch; the auth plugin forwards rotated refresh cookies from the SSR refresh call to the browser.

**Consequences.** Cookies are first-party, CORS is not needed for the web app (CORS is still configured on the API for other clients), and the HTTP-only API can stay private. Web and API must share the same public origin (via this proxy or a reverse proxy).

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

## ADR-012 — Local disk for slips with private streaming endpoint

**Context.** Object storage is an external dependency not available in local/demo environments, but slips must remain private.

**Decision.** Store validated slips under `UPLOAD_DIR/payments/<paymentId>-<uuid>.<ext>` with random names; never expose `UPLOAD_DIR` statically. `GET /api/v1/payments/:id/slip` checks the session and either ownership or an admin/receptionist role, resolves the path inside the upload root, sets `Cache-Control: private, no-store` and `X-Content-Type-Options: nosniff`, then streams the file. Orphaned files are removed if the DB transaction fails.

**Consequences.** Simple local operation; a multi-instance deployment needs a shared volume or an object-storage adapter. PDF slips are rendered in an iframe on the admin side and opened only by authorised staff.

**Status.** Accepted.

---

## ADR-013 — Background processing with BullMQ in the API process

**Context.** Hold expiry, appointment expiry, reminders and points expiry need scheduled work; the brief specifies Redis and BullMQ.

**Decision.** Register repeatable BullMQ jobs from `JobsScheduler` at startup on the `maintenance` queue. Tests disable jobs with `ENABLE_JOBS=false` and invoke service methods directly where time travel is needed. The API adds worker error listeners so Redis outages log warnings instead of crashing the process.

**Consequences.** One fewer deployable. Jobs run in the API process; with multiple replicas BullMQ idempotency and unique indexes protect against duplicate effects (reminders use `reminder_sent_at`, points lots use `expired_at`). Redis is required for readiness and job reliability.

**Status.** Accepted.

---

## ADR-014 — Hand-built CSS design system

**Context.** The brief requires a distinctive "quiet luxury / editorial" identity and rejects generic dashboard templates and purple SaaS aesthetics.

**Decision.** Use semantic CSS custom properties, a small set of reusable primitives and hand-written component styles, with self-hosted fonts (Instrument Serif, IBM Plex Sans, IBM Plex Sans Thai). No component/CSS framework is used.

**Consequences.** Full control over the brand and dense admin layout; styling discipline is manual. Screenshots are captured in `docs/screenshots` as visual evidence.

**Status.** Accepted.
