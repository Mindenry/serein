# API Guide

- **Base URL (hosted):** `https://serein-studio.netlify.app/api/v1` (Netlify rewrite to the NestJS function)
- **Base URL (local, direct):** `http://localhost:3001/api/v1`
- **Base URL (local, via web app):** `http://localhost:3000/api/v1` (same-origin Nuxt proxy)
- **Swagger UI:** `/api/docs` — **OpenAPI JSON:** `/api/docs-json` on local/Docker deployments. The hosted Netlify function runs with `API_DOCS=false`, so interactive docs are not served there.
- **Content type:** JSON, except payment slip submission (`multipart/form-data`) and CSV export (`text/csv`).

## Authentication and cookies

There is no token in JSON responses. A successful login/register/refresh sets:

| Cookie | Flags | Purpose |
| --- | --- | --- |
| `serein_access` | `HttpOnly`, `SameSite=Lax`, `Path=/`, secure per config, max-age 900 s | Short-lived JWT access token (`typ: access`). |
| `serein_refresh` | `HttpOnly`, `SameSite=Lax`, `Path=/api/v1/auth`, max-age 7 days | Opaque refresh token; only its SHA-256 hash is stored. Rotated on every refresh. |
| `serein_csrf` | readable by JS, `SameSite=Lax`, `Path=/`, max-age 7 days | Double-submit CSRF token. |

**CSRF:** Every unsafe request (`POST`, `PATCH`, `PUT`, `DELETE`) made with an auth cookie must send `X-CSRF-Token` equal to the `serein_csrf` cookie value. Login and register are exempt. Requests with no auth cookies are unaffected. `Authorization: Bearer <access JWT>` is also accepted by `AuthGuard` for non-browser clients (tokens can be minted only by the server/session flow).

**Refresh:** `POST /auth/refresh` with the refresh cookie and CSRF header returns 201 and sets new cookies. Reusing a rotated/revoked refresh token returns `401 REFRESH_REUSED` and revokes the whole token family. Password change, admin account disable and logout-all also invalidate outstanding access tokens.

**Common errors**

```json
{
  "statusCode": 409,
  "code": "SLOT_UNAVAILABLE",
  "message": "That time is no longer available. Please choose another slot.",
  "details": [{ "path": "field", "message": "optional validation detail" }],
  "timestamp": "2026-12-15T09:00:00.000Z",
  "path": "/api/v1/booking/holds"
}
```

Validation failures return `400 VALIDATION_ERROR` with `details[]`. Unknown errors return a generic `500 INTERNAL_ERROR`; details are logged server-side. Common codes: `UNAUTHENTICATED` (401), `FORBIDDEN` (403), `CSRF_FAILED` (403), `NOT_FOUND`/`*_NOT_FOUND` (404), `RATE_LIMITED` (429), `SLOT_UNAVAILABLE`, `HOLD_EXPIRED`, `OUT_OF_STOCK`, `INVALID_PAYMENT_STATE`, `DUPLICATE_TRANSFER_REFERENCE`, `NEGATIVE_STOCK`.

**Pagination:** list endpoints accept `page` (≥ 1, default 1) and `limit` (1–100) and return `{ items, page, limit, total, totalPages }`. Money values in JSON are decimal strings (e.g. `"2800.00"`); frontend view models include minor-unit fields (`*Minor`) for display.

## Public endpoints (no authentication)

| Method | Path | Description |
| --- | --- | --- |
| GET | `/health` | Liveness: status, uptime, timestamp. |
| GET | `/health/ready` | Readiness: checks PostgreSQL (`database`) and optional Redis (`redis`: `up`, `down` or `disabled` when `REDIS_URL` is empty); 503 with `{status:"not_ready", checks}` if the database is down or configured Redis is down. |
| GET | `/public/business` | Business/branch contact info, opening hours, payment instructions, shipping settings. Cached 60 s in Redis when configured; read directly from PostgreSQL otherwise. |
| GET | `/public/testimonials` | Active featured testimonials ordered by `sort_order`. |
| GET | `/public/product-categories` | Active categories with active product counts. |
| GET | `/public/products` | Paginated active products. Query: `page, limit, search, category (slug), sort (featured,newest,price_asc,price_desc,name_asc), featured, minPrice, maxPrice`. |
| GET | `/public/products/:slug` | Product detail with active variants (cost price omitted) and up to 4 related products. |
| GET | `/public/service-categories` | Active service categories with service counts. |
| GET | `/public/services` | Active services. Query: `search, category (slug), sort (featured,price_asc,price_desc,duration_asc,name_asc), featured`. |
| GET | `/public/services/:slug` | Service detail with assigned active, bookable staff. |
| GET | `/public/promotions` | Active, currently-valid public coupons that have not reached their usage limit. |
| POST | `/public/contact` | Contact form (throttled 5/min per IP). Body: `name, email, phone?, subject, message` (10–3000 chars). |
| POST | `/internal/maintenance` | Housekeeping for serverless deployments. Requires header `x-maintenance-secret` matching `MAINTENANCE_SECRET` (401 if missing/wrong or endpoint disabled). Returns `{expiredHolds, expiredAppointments, remindersSent, expiredPoints, durationMs}`. Called by the scheduled Netlify Function every 5 minutes. |
| GET | `/booking/availability` | Query: `serviceId, date (YYYY-MM-DD), staffId?` → slots with `startAt, endAt, localStart, localEnd, staffId, staffName, staffTitle, staffColor`, plus service duration/buffer/timezone. |
| POST | `/booking/quote` | Optional auth. Body: `serviceId, couponCode?` → price, discount, total, payable-now, coupon/couponError. |
| POST | `/checkout/quote` | Optional auth. Body: `items:[{variantId, quantity}], fulfillmentType (DELIVERY|PICKUP), couponCode?` → server-priced lines, subtotal, discount, shipping, total, coupon/couponError. |

## Auth

| Method | Path | Access | Description |
| --- | --- | --- | --- |
| POST | `/auth/register` | Public, throttled 20/min | Body: `fullName, email, password` (≥ 10 chars, upper/lower/digit), `phone?`. Creates user, profile, membership; sets cookies; returns `{ user, accessTokenExpiresAt, verification }` where `verification.demoUrl` is present only when no email provider is configured. Duplicate email → `409 EMAIL_IN_USE`. |
| POST | `/auth/login` | Public, throttled 60/min | Body: `email, password`. Invalid credentials → `401 INVALID_CREDENTIALS` (generic). Disabled account → `403 ACCOUNT_DISABLED`. |
| POST | `/auth/refresh` | Refresh cookie + CSRF, throttled 120/min | Rotates refresh token; returns `{ user, accessTokenExpiresAt }`. |
| POST | `/auth/logout` | Optional auth + CSRF | Revokes the current refresh family and clears auth cookies. |
| POST | `/auth/logout-all` | Any authenticated | Revokes all refresh tokens and sets `session_invalid_before` so outstanding access tokens are rejected. |
| GET | `/auth/me` | Authenticated | Fresh user record: `id, email, fullName, phone, role, businessId, branchId, staffProfileId, loyaltyTier, emailVerified`. |
| POST | `/auth/forgot-password` | Public, throttled 20/min | Body: `email`. Always `200 { ok: true }`; creates a 30-minute single-use reset token (SHA-256 hash stored) when the account exists. In demo mode (no email provider) the response also carries `demoUrl`. |
| POST | `/auth/reset-password` | Public, throttled 20/min | Body: `token, password`. Consumes the token, sets the new password, marks the email verified, revokes refresh sessions and stamps `session_invalid_before`. Invalid, expired or reused → `400 RESET_LINK_INVALID`. |
| POST | `/auth/verify-email` | Public, throttled 30/min | Body: `token`. Confirms the email address. Invalid, expired or reused → `400 VERIFY_LINK_INVALID`. |
| POST | `/auth/verify-email/resend` | Any authenticated, throttled 10/min | Issues a fresh 24-hour confirmation link for the signed-in user; returns `{ ok: true, alreadyVerified?, demoUrl? }`. |

## Customer account (`/me` — role CUSTOMER unless noted)

| Method | Path | Description |
| --- | --- | --- |
| GET / PATCH | `/me/profile` | Read/update `fullName, phone, dateOfBirth, marketingOptIn, notes`. |
| POST | `/me/password` | Body: `currentPassword, newPassword`. Revokes all sessions and access tokens; client must sign in again. |
| GET / POST | `/me/addresses` | List / create addresses (first address becomes default). |
| PATCH / DELETE | `/me/addresses/:id` | Update (including `isDefault`) / delete; deleting the default promotes another address. |
| GET | `/me/activity` | Last 50 audit entries performed by this user. |
| GET | `/me/membership` | Tier, balances, next tier, earn rate, expiry days, last 50 loyalty transactions. |
| GET | `/me/rewards` | Active rewards with `canRedeem`, plus this customer's redemptions (codes, status, expiry). |
| POST | `/me/rewards/redeem` | Body: `rewardId` → issues a single-use coupon; returns redemption with `couponCode`. |
| GET | `/me/appointments` | Paginated own appointments. Query: `page, limit, status?, upcoming=true`. |
| POST | `/appointments` | Confirm from a hold. Body: `holdId, idempotencyKey (8–100), couponCode?, customerNotes?, paymentMethod?`. Idempotent per customer + key. |
| GET | `/appointments/:id` | Own appointment detail with payments, history, `allowedTransitions`, `canReschedule`, `canCancel`. |
| POST | `/appointments/:id/reschedule` | Body: `staffId?, startAt` (ISO). Server revalidates the target slot. |
| POST | `/appointments/:id/cancel` | Body: `reason?`. Cancels upcoming appointment and rejects unpaid payments. |
| GET | `/orders` | Paginated own orders. Query: `page, limit, status?, search?`. |
| POST | `/orders` | Checkout. Requires `Idempotency-Key` header (8–100 chars). Body: `items:[{variantId, quantity}], fulfillmentType, couponCode?, addressId? | shippingAddress?, customerNote?, paymentMethod`. |
| GET | `/orders/:id` | Own order detail with items, payments, history, `canCancel`. |
| POST | `/orders/:id/cancel` | Body: `reason?`. Allowed only in `PENDING_PAYMENT`; releases stock reservations and closes unpaid payments. |
| GET | `/me/payments` | Own payment history. |
| GET | `/me/payments/:id` | Own payment detail with audit logs, refunds and QR data URL when awaiting payment. |
| POST | `/me/payments/:id/submit` | `multipart/form-data`: `slip` file (PNG/JPEG/WebP/PDF by magic bytes, ≤ 4 MB; optional only for `SANDBOX_CARD`), `transferReference` (required, unique, ≥ 4 chars for bank/QR), `note?`. Allowed from `PENDING` or `REJECTED`. The file is stored in `payments.slip_data` (`bytea`). |
| GET | `/payments/:id/slip` | Private slip stream from the database: owner or admin/receptionist role. `Cache-Control: private, no-store`, `X-Content-Type-Options: nosniff`. |
| GET | `/notifications` | Own notifications with `unreadCount`. Query: `limit`. |
| POST | `/notifications/:id/read`, `/notifications/read-all` | Mark one / all as read. |

## Booking holds (role CUSTOMER)

| Method | Path | Description |
| --- | --- | --- |
| POST | `/booking/holds` | Body: `serviceId, staffId? (null = any), startAt (ISO), idempotencyKey?`. Creates a 10-minute ACTIVE hold. `409 SLOT_UNAVAILABLE` if taken; `409`/`400` for invalid staff, past or far dates. |
| GET | `/booking/holds/:id` | Own hold state (`ACTIVE`, `CONSUMED`, `EXPIRED`, `RELEASED`; an expired active hold is reported as `EXPIRED`). |
| POST | `/booking/holds/:id/release` | Release an active hold. |

## Admin endpoints

All admin routes require authentication plus the listed permission (or a role with it). Roles: OWNER/SUPER_ADMIN have all permissions; MANAGER has all except `settings:write`; RECEPTIONIST has dashboard read, appointments, orders, payments, customers, catalog/inventory/schedules/promotions/membership reads, staff read, schedules write, messages; STAFF has no admin access.

### Dashboard, reports, audit
| Method | Path | Permission | Description |
| --- | --- | --- | --- |
| GET | `/admin/dashboard?from&to` | dashboard:read | KPIs, 14-day revenue trend, today's appointments, pending payments, low stock, top products/services, order snapshot. |
| GET | `/admin/reports?type&from&to` | reports:read | `type` ∈ overview, revenue, products, services, staff, appointments, customers, inventory. Returns `{ from, to, definition, cards[], tables[] }`. |
| GET | `/admin/reports/export?type&from&to` | reports:read | CSV download of the primary table (`overview` exports revenue). UTF-8 BOM, CRLF. |
| GET | `/admin/audit-logs?page&limit&search&entityType&action` | audit:read | Paginated sensitive-operation log. |

### Catalogue
| Method | Path | Permission |
| --- | --- | --- |
| GET/POST | `/admin/product-categories` | catalog:read / catalog:write |
| PATCH/DELETE | `/admin/product-categories/:id` | catalog:write (delete only when empty) |
| GET | `/admin/products?page&limit&search&categoryId&status` | catalog:read |
| GET / PATCH | `/admin/products/:id` | catalog:read / catalog:write |
| POST | `/admin/products` | catalog:write — create with `variants[]` (≥ 1) and opening stock (writes `PURCHASE_IN`) |
| POST | `/admin/products/:id/variants` | catalog:write — add variant with opening stock |
| PATCH | `/admin/variants/:variantId` | catalog:write — metadata/prices/threshold/active; `stockQuantity` ignored/not accepted |
| GET/POST | `/admin/service-categories` | catalog:read / catalog:write |
| PATCH/DELETE | `/admin/service-categories/:id` | catalog:write (delete only when empty) |
| GET | `/admin/services?search&categoryId&status` | catalog:read (returns all matching services) |
| GET / PATCH | `/admin/services/:id` | catalog:read / catalog:write (includes `staffIds`) |
| POST | `/admin/services` | catalog:write |

### Inventory
| Method | Path | Permission | Description |
| --- | --- | --- | --- |
| GET | `/admin/inventory?page&limit&search&lowStock&categoryId` | inventory:read | Variant stock rows with available, stock value and low-stock flag. |
| GET | `/admin/inventory/movements?page&limit&search&variantId&type` | inventory:read | Movement ledger. |
| POST | `/admin/inventory/:variantId/adjust` | inventory:write | Body: `type (PURCHASE_IN|RETURN_IN|ADJUSTMENT), quantity, note, unitCost?, supplierId?`. Blocks negative on-hand stock. |
| GET/POST | `/admin/suppliers` | inventory:read / inventory:write | List / create suppliers. |
| PATCH | `/admin/suppliers/:id` | inventory:write | Update supplier. |

### Orders, payments, promotions
| Method | Path | Permission | Description |
| --- | --- | --- | --- |
| GET | `/admin/orders?page&limit&search&status&fulfillmentType&from&to` | orders:read | Paginated order list. |
| GET | `/admin/orders/:id` | orders:read | Detail with customer contact, items, payments, history. |
| PATCH | `/admin/orders/:id/status` | orders:write | Body: `status, note?`. Allowed: PAID→PROCESSING; PROCESSING→READY_FOR_PICKUP (pickup) or SHIPPED (delivery); READY_FOR_PICKUP/SHIPPED→COMPLETED. Completion awards points. |
| POST | `/admin/orders/:id/cancel` | orders:write | Cancel an unpaid (`PENDING_PAYMENT`) order. |
| GET | `/admin/payments?page&limit&search&status&method&purpose` | payments:read | Paginated payments with customer and linked record. |
| GET | `/admin/payments/:id` | payments:read | Detail with slip URL, refunds, audit logs. |
| POST | `/admin/payments/:id/approve` | payments:write | Approve a `SUBMITTED` payment; applies order/appointment effects atomically. |
| POST | `/admin/payments/:id/reject` | payments:write | Body: `reason` (≥ 3 chars). Only `SUBMITTED`. Rejection extends a pending appointment's payment window. |
| POST | `/admin/payments/:id/refund` | payments:write | Body: `amount? (THB string; defaults to remaining), reason`. Only `APPROVED`/`PARTIALLY_REFUNDED`. |
| GET | `/admin/coupons?page&limit&search&status` | promotions:read | List coupons with redemptions and computed status. |
| POST | `/admin/coupons` | promotions:write | Create coupon. |
| PATCH | `/admin/coupons/:id` | promotions:write | Update mutable fields (name, description, dates, limits, max discount, min spend, active). Code/type/value/scope are immutable. |

### Appointments, staff, schedules
| Method | Path | Permission | Description |
| --- | --- | --- | --- |
| GET | `/admin/appointments?page&limit&search&status&date&from&to&staffId` | appointments:read | Paginated appointment list. |
| GET | `/admin/calendar?from&to&staffId?` | appointments:read | Calendar items for a date range (max 100). |
| GET | `/admin/appointments/:id` | appointments:read | Detail. |
| PATCH | `/admin/appointments/:id/status` | appointments:write | Body: `status, note?`. Legal transitions only; `PENDING_PAYMENT→CONFIRMED` must go through payment approval. |
| POST | `/admin/appointments/:id/cancel` | appointments:write | Cancel upcoming/checked-in appointment. |
| POST | `/admin/appointments/:id/reschedule` | appointments:write | Body: `staffId?, startAt`. |
| GET/POST | `/admin/staff` | staff:read / staff:write | List / create staff account + profile + default rota. |
| GET/PATCH | `/admin/staff/:id` | staff:read / staff:write | Detail (schedules, breaks, time off, serviceIds) / update. |
| PUT | `/admin/staff/:staffId/schedule` | schedules:write | Body: `{ schedules:[{dayOfWeek,startTime,endTime,isActive}], breaks:[{dayOfWeek,startTime,endTime,label}] }` — replaces the weekly rota. |
| GET | `/admin/time-off?status&staffId` | schedules:read | List leave/blocked requests. |
| POST | `/admin/staff/:staffId/time-off` | schedules:write | Create an immediately approved leave/block/training block. |
| PATCH | `/admin/time-off/:id` | schedules:write | Body: `status (APPROVED|REJECTED), note?` for pending requests. |

### Customers, membership, settings/content
| Method | Path | Permission | Description |
| --- | --- | --- | --- |
| GET | `/admin/customers?page&limit&search&status` | customers:read | Customer list with membership, order/appointment counts and total spent. |
| GET | `/admin/customers/:id` | customers:read | Detail with addresses and recent orders/appointments/payments. |
| PATCH | `/admin/customers/:id` | customers:write | Update name, phone, notes, marketing opt-in, active flag. Deactivation revokes sessions and blocks login. |
| GET | `/admin/members?page&limit&search` | membership:read | Member balances and tiers. |
| POST | `/admin/members/:customerId/adjust-points` | membership:write | Body: `points (non-zero int, negative deducts), description`. Balance cannot go below zero. |
| GET/POST | `/admin/rewards` | membership:read / membership:write | List / create rewards. |
| PATCH | `/admin/rewards/:id` | membership:write | Update reward. |
| GET / PATCH | `/admin/settings` | settings:read / settings:write | Read/update typed settings. Owner/Super Admin only can write. |
| GET | `/admin/testimonials` | settings:read | All testimonials. |
| POST / PATCH / DELETE | `/admin/testimonials[/:id]` | content:write | Create / update / delete testimonials. |
| GET | `/admin/contact-messages?page&limit&search&status` | messages:read | Contact inbox. |
| PATCH | `/admin/contact-messages/:id` | messages:write | Body: `status (NEW|READ|ARCHIVED)`. |

## Staff portal (`/staff` — role STAFF)

| Method | Path | Description |
| --- | --- | --- |
| GET | `/staff/me` | Own profile, weekly rota, breaks, assigned services, time-off history. |
| GET | `/staff/overview?date` | Counts and appointments for a day, plus next upcoming appointment. |
| GET | `/staff/calendar?from&to` | Own appointments in a date range. |
| GET | `/staff/time-off` | Own requests/blocks. |
| POST | `/staff/time-off` | Request leave/training: `type (LEAVE|TRAINING), startAt, endAt, reason` → PENDING for manager decision. |
| GET | `/staff/appointments/:id` | Own appointment detail only (others → 403). |
| PATCH | `/staff/appointments/:id/status` | Own appointments only; legal transitions (`CHECKED_IN`, `IN_SERVICE`, `COMPLETED`, `NO_SHOW`). |

## cURL examples

```bash
# Login and keep cookies
curl -c cookies.txt -H "Content-Type: application/json" \
  -d '{"email":"customer@serein.example","password":"Customer@12345!"}' \
  http://localhost:3000/api/v1/auth/login

# Read the CSRF cookie value (Linux/macOS)
CSRF=$(awk '$6=="serein_csrf"{print $7}' cookies.txt)

# Server-priced quote
curl -s -b cookies.txt -H "Content-Type: application/json" -H "X-CSRF-Token: $CSRF" \
  -d '{"items":[{"variantId":"<uuid>","quantity":2}],"fulfillmentType":"PICKUP","couponCode":"WELCOME10"}' \
  http://localhost:3000/api/v1/checkout/quote

# Submit a payment slip
curl -s -b cookies.txt -H "X-CSRF-Token: $CSRF" \
  -F "transferReference=DEMO-REF-001" -F "slip=@sample-slip.png" \
  http://localhost:3000/api/v1/me/payments/<payment-id>/submit
```

The payment slip example uses the demo file at `apps/web/public/images/demo/sample-slip.png`. Swagger UI provides an interactive view of the same routes.
