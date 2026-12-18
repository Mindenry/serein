# SEREIN — System Architecture

## 1. Context and scope

SEREIN is a modular monolith serving one physical studio in its first release. The system covers:

- a public website and e-commerce storefront,
- service catalogue and appointment booking,
- deposit and payment review (sandbox provider),
- customer accounts with membership points and rewards,
- staff scheduling and a staff portal,
- inventory, promotions and an operational admin dashboard with reporting.

The architecture keeps `business_id` (and `branch_id` where operationally relevant) on core records so additional branches can be introduced without redesigning tables. The first-release UI intentionally manages a single business and branch.

```
Customer / Staff / Admin browser
            │  HTTPS (same origin)
            ▼
┌──────────────────────────────┐
│ Nuxt 4 SSR (apps/web)        │
│  pages, components, layouts  │
│  server/api/[...path].ts ────┼──────────────┐
└──────────────────────────────┘              │ server-side proxy
                                              ▼
                              ┌────────────────────────────────┐
                              │ NestJS API (apps/api)          │
                              │ guards → controllers → services │
                              │ Drizzle ORM, BullMQ, JWT, Zod  │
                              └───────┬───────────────┬────────┘
                                      │               │
                              ┌───────▼──────┐  ┌─────▼──────┐
                              │ PostgreSQL 18│  │ Redis 7.4  │
                              │ (Neon hosted)│  │ optional:  │
                              │ source of    │  │ cache +    │
                              │ truth + slips│  │ BullMQ     │
                              └──────────────┘  └────────────┘
```

**Hosted topology on Netlify:** the Nuxt app is generated as a static SPA and served from the CDN; `/api/*` is rewritten to a single Netlify Function that runs the same NestJS app through `serverless-http`. A second scheduled Netlify Function calls `POST /api/v1/internal/maintenance` every 5 minutes. The hosted database is Neon PostgreSQL over TLS; Redis is not used (`ENABLE_JOBS=false`, cache disabled). The local/self-hosted topology above adds SSR and optional Redis. See `docs/operations/DEPLOYMENT.md`.

The API is a single deployable process with clear module boundaries. There are no microservices because the domain does not justify distributed transactions, and the most sensitive invariants (booking overlap, stock reservation, payment approval, points balance) are best enforced inside one relational database.

## 2. Repository layout

| Path | Responsibility |
| --- | --- |
| `apps/web` | Nuxt 4.7 / Vue 3 / TypeScript UI. Public, account, admin and staff areas. Also hosts the same-origin `/api/**` proxy. |
| `apps/api` | NestJS application: controllers, guards, services, Drizzle schema/migrations, seed, integration tests. |
| `packages/shared` | Framework-free logic used by both API and web: role/permission matrix, statuses and transition maps, money helpers, coupon maths, time helpers, Zod request schemas. |
| `packages/types` | Frontend-facing view-model/DTO types (`ProductDetail`, `AppointmentDetail`, `DashboardOverview`, …). |
| `packages/config` | Shared ESLint flat config and base `tsconfig`. |
| `e2e` | Playwright end-to-end journeys, fixtures, screenshot script. |
| `infra/docker` | API/web Dockerfiles, Docker Compose (PostgreSQL 18 + Redis + API + web), PostgreSQL init SQL. |
| `netlify/`, `netlify.toml`, `scripts/` | Netlify build/routing config, function sources (scheduled maintenance), function bundling and deploy scripts. |
| `docs` | Architecture, database, API, testing, security, operations, product docs and screenshots. |

Build graph: `@serein/shared` and `@serein/types` compile with `tsup` to CJS + ESM + d.ts; the API compiles with `tsc` to CommonJS; Nuxt builds SSR output into `apps/web/.output`.

## 3. Backend modules

| Module | Key responsibilities |
| --- | --- |
| `auth` | Register, login, refresh rotation + reuse detection, logout, logout-all, `/auth/me`, cookie emission. |
| `catalog` | Public product/service/category/promotion reads; admin CRUD for products, variants, services, categories. |
| `inventory` | Stock queries, movement history, recorded adjustments, suppliers. |
| `promotions` | Coupon eligibility engine (`evaluate`) and admin CRUD; locks the coupon row during redemption. |
| `payments` | Sandbox provider intent creation, slip validation and storage in PostgreSQL (`bytea`), submission, approval/rejection/refund, payment audit logs. Applies approval/refund effects to orders and appointments. |
| `orders` | Server quote, checkout order creation (idempotent), stock reservation/commit/release, admin fulfilment transitions, customer cancel, loyalty integration. |
| `booking` | Availability calculation, availability-based holds, concurrency-safe appointment creation, reschedule, cancel, expiry. |
| `staff` | Staff accounts/profiles, service assignment, rota/breaks, leave decisions, staff portal endpoints. |
| `customers` | Profile, password change, addresses, activity, admin customer list/detail/update. |
| `membership` | Membership summary, earn/redeem/adjust/expire/reverse points, reward catalogue, members admin. |
| `settings` | Typed business settings, public business info with Redis cache, testimonials, contact inbox. |
| `reviews` | Customer reviews: public approved-only listing with summary, self-service create/edit (purchase- or visit-gated), admin moderation queue with approve/reject/delete. |
| `reports` | Dashboard aggregate (`DashboardService`) and date-ranged reports + CSV export (`ReportsService`). |
| `notifications` | In-app notifications (list, unread count, mark read, mark all). |
| `audit` | Global append-only audit log writes and admin listing. |
| `jobs` | BullMQ repeatable maintenance jobs and processors. |
| `health` | Liveness and readiness checks (PostgreSQL + optional Redis; reports `disabled` when Redis is not configured). |
| `maintenance` | Secret-protected `POST /internal/maintenance` endpoint running the same housekeeping as the BullMQ jobs (stale holds, unpaid appointment expiry, reminders, loyalty expiry). Used by the Netlify scheduled function. |

Global providers in `AppModule`: `DatabaseModule` (`pg` Pool + Drizzle), `CacheModule` (ioredis client when `REDIS_URL` is set, otherwise a no-op `CacheService`), `AuditModule`, `NotificationsModule`, `SettingsModule`, plus global guards, exception filter and request logging interceptor. BullMQ (`BullModule` + `JobsModule`) is registered only when `ENABLE_JOBS !== 'false'`; the Netlify function runs with it disabled.

### 3.1 Request pipeline

1. `ThrottlerGuard` — per-route/IP rate limiting (in-memory storage).
2. `CsrfGuard` — for unsafe methods, if an auth cookie is present, requires `X-CSRF-Token` to equal the `serein_csrf` cookie (constant-time compare). Login/register are exempt.
3. `AuthGuard` — verifies the access JWT (`typ: access`), loads the user from PostgreSQL on every request, checks `is_active` and `sessionInvalidBefore` against `iatMs`, attaches `request.user` with the fresh role and `staffProfileId`. Supports `@Public()` and `@OptionalAuth()`.
4. `RolesGuard` / `PermissionsGuard` — checks `@Roles(...)` and `@RequirePermissions(...)` against the role matrix.
5. Controllers validate input with `zodPipe(schema)` and delegate to services.
6. `GlobalExceptionFilter` emits `{ statusCode, code, message, details?, timestamp, path }`; unknown errors become a generic `500 INTERNAL_ERROR` (details are logged, not returned).
7. `RequestLoggingInterceptor` emits structured JSON access logs.

## 4. Authentication and session design

- Passwords: Argon2id through `hash-wasm` (WebAssembly; `memorySize=19456` KiB, `iterations=2`, `parallelism=1`, 16-byte random salt, 32-byte hash, standard PHC encoded string).
- Access token: JWT signed with `JWT_ACCESS_SECRET`, default TTL 900 s. Payload includes `sub`, `email`, `role`, `typ: "access"`, `iatMs`.
- Refresh token: 48 random bytes (base64url), only a SHA-256 hash is stored in `refresh_tokens`; grouped into a `family_id`. Cookie `serein_refresh` is `httpOnly`, `SameSite=Lax`, path `/api/v1/auth`, max-age `REFRESH_TOKEN_TTL_DAYS`.
- Rotation: each refresh revokes the presented row (`revoked_at`, `replaced_by_token_id`) and inserts a new token in the same family. If a revoked token is presented again, the whole family is revoked and `auth.refresh_reuse_detected` is audited.
- Immediate access revocation: `users.session_invalid_before` is set on password change and logout-all; `AuthGuard` rejects tokens whose `iatMs` is older than that timestamp.
- CSRF: `serein_csrf` is a readable random cookie; the frontend echoes it in `X-CSRF-Token` for every non-GET request via `useApi`.
- Cookies are first-party because the browser only talks to the Nuxt origin; Nuxt proxies `/api/**` to NestJS.

## 5. Booking concurrency and availability

### 5.1 Slot derivation

`BookingService.availability()` computes slots for one service, date and optional staff member:

1. Load active service; validate date (Bangkok) not in the past and within 90 days.
2. Candidate staff = active, bookable users assigned to the service in `staff_services` (or the requested staff only).
3. For each staff member, load:
   - active weekly schedule windows and breaks for that weekday,
   - approved `staff_time_off` overlapping the day,
   - blocking appointments (`PENDING_PAYMENT`, `PENDING_CONFIRMATION`, `CONFIRMED`, `CHECKED_IN`, `IN_SERVICE`) overlapping the day, using `[start_at, buffer_end_at)`,
   - active, unexpired `booking_holds` using `[start_at, buffer_end_at)`.
4. Iterate each working window in 30-minute steps from its start. A candidate is valid only if:
   - service end and buffer end fit inside the window,
   - start is at least one minute in the future,
   - `[start, end + buffer)` does not overlap any break, leave/blocked period, blocking appointment or active hold.
5. Return slots sorted by start time then staff name, in UTC ISO plus Bangkok local labels.

Because existing appointments use their `buffer_end_at`, the buffer is enforced on the existing side; the candidate's own buffer is included when testing overlaps, so buffers are respected on both sides.

### 5.2 Hold creation (concurrency critical section)

Inside one PostgreSQL transaction (`isolationLevel: 'read committed'`):

1. Lock the customer's membership row (`FOR UPDATE`) — serialises idempotent retries for the same customer.
2. Return the existing hold if `(customer_id, idempotency_key)` already exists.
3. Resolve candidate staff, lock all candidate `staff_profiles` rows in ascending id order with `FOR UPDATE`. This is the **serialisation point** for all writers that can occupy a staff member's calendar (holds, appointment creation, reschedule, and admin-created time off).
4. For each candidate, recompute `availability()` inside the transaction. Under `READ COMMITTED`, consistent reads see any hold/appointment committed while this transaction waited for the staff lock.
5. Pick the first candidate with a slot at the exact requested `startAt`; insert the hold with `expires_at = now + bookingHoldMinutes` (default 10, configurable 1–10).
6. Audit and commit.

Two concurrent requests for the same staff member and time therefore queue on the staff row; the second sees the first hold and gets `409 SLOT_UNAVAILABLE`. Two requests for different staff can proceed independently, and "any available" requests may legitimately succeed with different staff.

### 5.3 Hold consumption and appointment confirmation

`POST /appointments` (idempotent per customer + key) runs in a `READ COMMITTED` transaction:

1. Lock the customer's membership row; return existing appointment for the same idempotency key.
2. Lock the hold row `FOR UPDATE`; require ownership, `status = ACTIVE`, `expires_at > now`.
3. Lock the staff row; recompute availability **excluding this hold** and require the held start time to still be available (revalidates rota/leave/other bookings).
4. Lock the coupon row if a coupon is supplied; validate eligibility; compute price, discount, total and deposit/payable-now (deposit capped at total; if no deposit, full price is payable online).
5. Insert the appointment (`PENDING_PAYMENT` when payable now > 0, else `CONFIRMED`), its item snapshot and status history; mark the hold `CONSUMED`; record coupon redemption; create a pending sandbox payment when payable now > 0.

Reschedule locks the target staff row and recomputes availability excluding the appointment being moved. Cancellation locks the appointment and rejects unpaid payments. Expired active holds are ignored by availability immediately and marked `EXPIRED` by a maintenance job.

### 5.4 Expiry

- Holds: BullMQ `cleanup-holds` every minute (or the Netlify scheduled maintenance function every 5 minutes) marks active holds with `expires_at <= now` as `EXPIRED`. Availability already ignores expired holds immediately.
- Pending-payment appointments: BullMQ `expire-pending-appointments` every minute (or the maintenance function every 5 minutes) transitions `PENDING_PAYMENT` appointments past `payment_due_at` to `EXPIRED`, unless a payment is `SUBMITTED` awaiting review. Open payments become `REJECTED`, coupon redemptions are released, and the customer is notified.
- Rejecting a deposit payment extends `payment_due_at` by `appointmentPaymentWindowMinutes` so the customer can resubmit.

## 6. Orders, inventory and payments

### 6.1 Quote and checkout

- `POST /checkout/quote` prices lines from `product_variants` (never from client prices), computes shipping (delivery fee when subtotal < threshold; pickup free) and evaluates an optional coupon.
- `POST /orders` requires `Idempotency-Key` (8–100 chars) and locks the customer's membership row before checking for an existing `(customer_id, idempotency_key)` order.
- Variants are locked in sorted id order; availability = `stock_quantity − reserved_quantity`; any shortage aborts with `409 OUT_OF_STOCK`.
- Order items store immutable snapshots (product name, variant name, SKU, image, unit price, line total). Coupon usage is recorded in `coupon_redemptions` while the coupon row is locked.
- Stock is **reserved** (`reserved_quantity += qty`, `RESERVED` movement). A payment record (`PENDING`) is created for the total. Zero-total orders (fully discounted) are confirmed immediately and stock is committed.

### 6.2 Payment approval effects

`POST /admin/payments/:id/approve` (requires `status = SUBMITTED`) locks the payment row and, in the same transaction:

- **Order payment:** locks the order, requires `PENDING_PAYMENT`, sets `PAID`/`paid_at`, appends history, then locks each variant and commits reserved stock (`stock_quantity -= qty`, `reserved_quantity -= qty`, `SALE_OUT` movement with negative quantity and reserved delta). Notifies the customer.
- **Appointment payment:** locks the appointment, requires `PENDING_PAYMENT`, sets `CONFIRMED`, adds the paid amount, clears `payment_due_at`, appends history, and notifies the customer and assigned staff member.

A submitted slip or reference is mandatory; `PENDING` payments cannot be approved. Re-approval returns `409 INVALID_PAYMENT_STATE`.

### 6.3 Refunds

`POST /admin/payments/:id/refund` locks the payment, sums completed refunds, validates the amount against the remaining balance, inserts a `COMPLETED` sandbox refund, and updates the payment to `PARTIALLY_REFUNDED` or `REFUNDED`.

- Full order refund: order becomes `REFUNDED`, history entry added, and if points were already awarded `MembershipService.reverseOrderPoints` inserts a `REVERSAL` loyalty transaction and adjusts the balance.
- Appointment refund: paid amount is reduced; only a **full** refund cancels an upcoming appointment (`CANCELLED`, history, reason). Partial refunds leave it confirmed.

### 6.4 Order status machine

```
PENDING_PAYMENT ──(payment approved)──▶ PAID
PENDING_PAYMENT ──(customer/admin cancel; reservation released)──▶ CANCELLED
PAID ──▶ PROCESSING ──(PICKUP)──▶ READY_FOR_PICKUP ──▶ COMPLETED
                       └─(DELIVERY)─▶ SHIPPED ─────────▶ COMPLETED
PAID / PROCESSING / READY_FOR_PICKUP / SHIPPED / COMPLETED ──(full refund)──▶ REFUNDED
```

`PATCH /admin/orders/:id/status` rejects direct `PAID`, `CANCELLED` and `REFUNDED` transitions; those must happen through payment approval, cancellation or refund endpoints respectively. Completion credits membership points using `floor(totalMinor / 100 / earnRateThbPerPoint)` and sets `points_awarded_at`. The unique `(order_id, type)` index on `loyalty_transactions` prevents duplicate `EARN` entries.

## 7. Loyalty, promotions and settings

- **Membership** (`memberships`): one row per customer with `tier`, `points_balance`, `lifetime_points`. Every change locks the membership row `FOR UPDATE` and appends a `loyalty_transactions` row (`EARN`, `REDEEM`, `ADJUST`, `EXPIRE`, `REVERSAL`).
- **Expiry:** `expirePoints` processes `EARN` lots with `expires_at <= now` and `expired_at IS NULL`, writes an `EXPIRE` transaction and deducts from the balance (never below zero).
- **Rewards:** redemption checks the locked balance, generates a unique single-use coupon (`SR-XXXXXX`) valid for the reward's validity days, writes `reward_redemptions`, and marks the coupon `USED` when redeemed on an order or appointment. Cancelling an unpaid linked order/appointment restores the reward to `ACTIVE`.
- **Coupons:** `PromotionsService.evaluate()` checks active flag, date window, scope (`ALL`/`PRODUCT`/`SERVICE`, optional `target_id`), membership-only, total usage limit, per-customer limit, minimum spend and eligible subtotal. With `lock=true` it selects the coupon `FOR UPDATE`, serialising concurrent redemptions of the same coupon. Discount = `min(percent/fixed, max_discount, eligible subtotal)` using integer satang.
- **Settings:** typed definitions (numbers with min/max, strings with max length) in `SETTINGS_DEFINITIONS`; updates validate, upsert and audit in one transaction, then invalidate the `public:business` Redis cache.

## 8. Background jobs and cache

Queue `maintenance` (BullMQ, prefix `serein`):

| Job | Cadence | Action |
| --- | --- | --- |
| `cleanup-holds` | 60 s | Expire active holds past `expires_at`. |
| `expire-pending-appointments` | 60 s | Expire unpaid appointments past `payment_due_at` (unless a slip is submitted). |
| `appointment-reminders` | 15 min | Create an in-app reminder once for `CONFIRMED` appointments starting in 23–25 h (`reminder_sent_at` guard). |
| `expire-loyalty` | 24 h | Expire membership points lots past `expires_at`. |

Jobs can be disabled with `ENABLE_JOBS=false` (used in API tests and on Netlify); when disabled the BullMQ root module, queue and worker are not registered at all, so no Redis connection is attempted. When Redis is configured but unreachable, the scheduler logs failures and keeps the API running in a degraded mode; `/health/ready` reports Redis as down.

On serverless deployments the same maintenance operations are exposed at `POST /api/v1/internal/maintenance`, protected by `x-maintenance-secret` matching `MAINTENANCE_SECRET`. `MaintenanceService.runAll()` runs hold cleanup, pending-appointment expiry, 24-hour reminders and loyalty expiry in one call; `netlify/functions/maintenance.mts` invokes it every 5 minutes.

Redis cache: only public business info (`public:business`, 60 s TTL), invalidated on settings updates. When `REDIS_URL` is empty, `CacheService` skips all reads/writes and `/health/ready` reports `redis: "disabled"`. When Redis is configured but fails, the cache logs a warning and degrades to uncached reads.

## 9. Frontend architecture

- **Rendering:** Nuxt 4.7 SSR locally (`ssr: true` by default) and a static SPA when `NUXT_SPA=true` (the Netlify build uses `nuxt generate`). Auth/session is bootstrapped in `plugins/auth.ts`: `/auth/me`, then one refresh attempt on 401 when the CSRF cookie exists. On the server, rotated `Set-Cookie` headers from the API are appended to the SSR response; in the browser (SPA), the browser sends its own cookies and the refreshed session is read from the response body. `plugins/cart.client.ts` hydrates the localStorage cart after mount to avoid hydration mismatches.
- **API client:** `useApi()` wraps `useRequestFetch()`, attaches the CSRF header, normalises errors into `ApiRequestError`, and retries once after a successful `/auth/refresh` on 401.
- **State:** composables built on `useState` (`useAuth`, `useCart`, `useToast`, `useConfirm`); no extra state library.
- **Layouts:** `default` (storefront), `auth`, `account`, `admin` (sidebar, breadcrumbs, module search, notifications, profile menu), `staff`.
- **Styling:** hand-written CSS with no framework. `apps/web/assets/css/main.css` holds the structural base and legacy screen rules; `apps/web/assets/css/atelier.css` is the active Nocturne Botanica layer (tokens, primitives and page overrides) loaded after it. Fonts are self-hosted Fontsource packages.
- **Time & money:** display formatting is centralised in `useFormat()` using `Intl` with `timeZone: 'Asia/Bangkok'`. Server inputs are ISO timestamps; admin `datetime-local` values are interpreted as `+07:00`.
- **Images:** photographed stand-ins are bundled under `apps/web/public/images/` (sourced from Unsplash) for the demo.

## 10. Data and time conventions

- **Money:** `DECIMAL(12,2)` (`numeric`) in PostgreSQL; `string` at the Drizzle boundary; converted to integer satang (`toMinor`) for all arithmetic in shared helpers. Client-submitted prices are ignored.
- **Time:** all `timestamptz(3)` columns store UTC instants. Business dates (availability, report buckets, dashboard "today", opening hours) are interpreted in `Asia/Bangkok` using Luxon on the server and `Intl` on the web.
- **IDs:** UUID v4 strings (`varchar(36)`).
- **Soft deletion:** not used except `is_active` flags on catalogue, staff and coupon records; orders/payments/appointments are never deleted.

## 11. Extension points

- **Payment gateway:** implement `PaymentProvider` (`createIntent`) and register it under `PAYMENT_PROVIDER`; webhook handling would add a new controller/service that calls the same approval/refund effects.
- **Multiple branches:** records already carry `branch_id`; add branch-scoped filters in services and a branch switcher in admin, plus branch pricing/rota policies.
- **Email/SMS:** replace/extend `NotificationsService.create()` with channel adapters.
- **Object storage:** replace the `payments.slip_data` `bytea` read/write in `PaymentsService` with an S3-compatible adapter if slip volume grows.
- **Thai localization:** copy currently lives in templates; add `@nuxtjs/i18n` with message catalogues. The font stack already supports Thai.
