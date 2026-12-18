# Database Design

- **Engine:** PostgreSQL 18 (local 18.6; Neon PostgreSQL 18.7 in the hosted Netlify deployment), UTF-8 encoding
- **Schema source:** `apps/api/src/db/schema.ts` (`drizzle-orm/pg-core`)
- **Migrations:** `apps/api/drizzle/`
  - `0000_true_nightmare.sql` — complete baseline schema (39 tables, indexes, foreign keys) generated after the move from MySQL 8.4 to PostgreSQL. It includes `users.session_invalid_before` and `payments.slip_data` (`bytea`).
  - `0001_greedy_black_cat.sql` — adds the `reviews` table (customer reviews of products and services with moderation status) and its indexes (40 tables total).
- **Migration runner:** `pnpm db:migrate` (`drizzle-orm/node-postgres/migrator`); the API never uses schema push/sync.
- **Platform note:** the first build used MySQL 8.4 (`mysql2`). Netlify's plan could not host MySQL, so the data layer was ported to PostgreSQL 18 (Neon on Netlify). Column semantics are preserved; see `docs/architecture/DECISION_RECORDS.md` ADR-015.

## Conventions

| Concern | Convention |
| --- | --- |
| Primary keys | `varchar(36)` UUID strings generated in the application. Non-sequential and safe to expose. |
| Money | `decimal(12,2)` (`numeric`); returned as strings by `pg`; converted to integer satang for arithmetic. Never `float`/`double`. |
| Percentages | `decimal(12,2)` (e.g. `10.00` = 10%), converted to basis points before multiplying. |
| Timestamps | `timestamp(3) with time zone` (`timestamptz`), stored and compared as UTC instants. Defaults `CURRENT_TIMESTAMP(3)`. Business dates are derived in `Asia/Bangkok`. |
| Statuses | `text` columns with TypeScript enum constraints (`text('status', { enum: [...] })`) matching the unions in `@serein/shared`; transition rules live in shared maps and services. |
| JSON | `jsonb` (`specialties`, `shipping_address`, audit/payment metadata, settings values). |
| Binary | `bytea` for uploaded payment slips (`payments.slip_data`). |
| Soft delete | Not used for transactional records. `is_active` flags exist on branches, users, categories, products, variants, staff, services, coupons, rewards, testimonials and suppliers. |
| IDs in URLs | Public IDs are UUIDs validated with `ParseUUIDPipe`. |
| Multi-branch | `business_id` on all business tables; `branch_id` on branches, users, staff, orders, appointments, holds and payments. |

## Tables by domain

### Tenancy and identity

| Table | Purpose and notable columns / constraints |
| --- | --- |
| `businesses` | Studio identity: name, legal name, timezone (default `Asia/Bangkok`), currency (`THB`), email, phone, address. |
| `branches` | Physical locations. Unique `(business_id, code)`; seeded single active branch `SKV01`. |
| `users` | Sign-in accounts. Unique `email`; `password_hash` (Argon2id); `role` enum (SUPER_ADMIN, OWNER, MANAGER, RECEPTIONIST, STAFF, CUSTOMER); `is_active`; `last_login_at`; `session_invalid_before`; indexes on `email` and `role`. |
| `refresh_tokens` | Hashed refresh sessions. Unique `token_hash`; `family_id` index; `replaced_by_token_id`; `expires_at`; `revoked_at`; request `ip`/`user_agent`. |
| `customer_profiles` | 1:1 with customer users: date of birth, marketing opt-in, notes. Unique `user_id`. |
| `customer_addresses` | Saved delivery addresses; index on `customer_id`. |
| `staff_profiles` | 1:1 with staff users. `display_name`, `title`, `bio`, `specialties` `jsonb` (default `[]`), `color`, `is_bookable`, `is_active`. Unique `user_id`; index on `branch_id`. |
| `staff_services` | Composite primary key `(staff_id, service_id)`. |
| `staff_schedules` | Weekly recurring windows `(day_of_week 0=Sun…6=Sat, start_time, end_time, is_active)`; index `(staff_id, day_of_week)`. |
| `staff_breaks` | Unpaid breaks per weekday; index `(staff_id, day_of_week)`. |
| `staff_time_off` | Leave/blocked/training ranges with `status` (PENDING/APPROVED/REJECTED), `reason`, `review_note`, reviewer and timestamps. Index `(staff_id, start_at, end_at)` and `status`. |

### Catalogue

| Table | Purpose and notable columns / constraints |
| --- | --- |
| `service_categories` | Slug unique per business; sort order, active flag. |
| `services` | Category FK, name, slug unique per business, descriptions, image, `duration_minutes`, `buffer_minutes`, `price`, `deposit_amount`, `is_active`, `is_featured`. |
| `product_categories` | Slug unique per business; sort order, active flag. |
| `products` | Category FK, name, slug unique per business, short/full description, image, ingredients, how to use, featured/active flags. |
| `product_variants` | Product FK, name, unique `sku`, `barcode`, `cost_price`, `selling_price`, `stock_quantity` (on hand), `reserved_quantity`, `low_stock_threshold`, `is_active`. |
| `suppliers` | Supplier contact details for purchase-in movements. |
| `inventory_movements` | Append-only stock ledger: `type` enum (PURCHASE_IN, SALE_OUT, RETURN_IN, ADJUSTMENT, RESERVED, RELEASED), signed `quantity` and `reserved_delta`, before/after for stock and reserved, reference type/id, note, optional supplier, actor, timestamp. Indexes `(variant_id, created_at)` and `(reference_type, reference_id)`. |

### Promotions, orders and checkout

| Table | Purpose and notable columns / constraints |
| --- | --- |
| `coupons` | Unique `code`; `type` (PERCENTAGE/FIXED_AMOUNT); `value`; `min_spend`; nullable `max_discount`; `scope` (ALL/PRODUCT/SERVICE); nullable polymorphic `target_id`; `starts_at`/`ends_at`; nullable `usage_limit` and `per_customer_limit`; `membership_only`; `is_active`. Index `(is_active, starts_at, ends_at)`. |
| `coupon_redemptions` | Coupon usage: `coupon_id`, `customer_id`, nullable `order_id`/`appointment_id`, `discount_amount`. Index `(coupon_id, customer_id)`, `order_id`, `appointment_id`. |
| `orders` | Unique `order_number`; unique `(customer_id, idempotency_key)`; `status` enum (8 states); `fulfillment_type` (DELIVERY/PICKUP); subtotal, discount_total, shipping_total, total; coupon snapshot; `shipping_address` JSON; note; `placed_at`, `paid_at`, `completed_at`, `cancelled_at`, `cancel_reason`, `points_awarded_at`. Indexes on customer/date, status, paid_at. |
| `order_items` | Immutable snapshot per line: product/variant IDs, names, SKU, image, `unit_price`, `quantity`, `line_total`. |
| `order_status_history` | From/to status, note, actor, timestamp. |

### Booking and appointments

| Table | Purpose and notable columns / constraints |
| --- | --- |
| `booking_holds` | Temporary slot reservations: staff, service, start/end/`buffer_end_at`, `expires_at`, `status` (ACTIVE/CONSUMED/EXPIRED/RELEASED), customer, optional idempotency key with unique `(customer_id, idempotency_key)`. Indexes `(staff_id, start_at, end_at, status)`, `(status, expires_at)`. |
| `appointments` | Unique `appointment_number`; unique `(customer_id, idempotency_key)`; staff, service, snapshotted service name, duration, buffer; start/end/buffer_end; `status` enum (9 states); price, discount, total, deposit, paid amounts; coupon snapshot; notes; hold link; `payment_due_at`; `reminder_sent_at`; lifecycle timestamps; `reschedule` provenance. Indexes `(staff_id, start_at, end_at)`, `(customer_id, start_at)`, status, start_at. |
| `appointment_items` | Service snapshot lines (type SERVICE, name, duration, unit price, quantity, line total). |
| `appointment_status_history` | From/to status, note, actor, timestamp. |

### Payments, refunds and audit

| Table | Purpose and notable columns / constraints |
| --- | --- |
| `payments` | Unique `payment_number`, unique `reference`, unique nullable `transfer_reference`; business/branch; customer; nullable `order_id` and `appointment_id`; `purpose` (ORDER/DEPOSIT/BALANCE); `method` (PROMPTPAY_QR/BANK_TRANSFER/SANDBOX_CARD); `provider` (`sandbox`); `status` (PENDING/SUBMITTED/APPROVED/REJECTED/REFUNDED/PARTIALLY_REFUNDED); `amount`; `qr_payload`; private slip metadata (`slip_file` logical name, `slip_mime`, `slip_original_name`) and slip bytes (`slip_data bytea`); `submitted_at`, `reviewed_by/at`, `rejection_reason`, `paid_at`. Indexes on order, appointment, status, paid_at. |
| `payment_audit_logs` | Append-only transition log: payment, action, from/to status, actor, JSON metadata, timestamp. |
| `refunds` | Payment FK, order/appointment, amount, reason, status (COMPLETED/REJECTED), requester, processor, created/processed times. |
| `audit_logs` | Business-wide sensitive operation log: actor, action, entity type/id, summary, JSON before/after, IP, user agent, timestamp. Indexes on created_at and entity. |

### Membership and content

| Table | Columns / constraints |
| --- | --- |
| `memberships` | Unique `customer_id`; `tier` (MEMBER/SILVER/GOLD); `points_balance`; `lifetime_points`. |
| `loyalty_transactions` | Ledger: `membership_id`, `customer_id`, `type` (EARN/REDEEM/ADJUST/EXPIRE/REVERSAL), signed `points`, optional order/appointment, description, `expires_at`, `expired_at`, creator. Unique `(order_id, type)` and `(appointment_id, type)`; indexes `(customer_id, created_at)` and `(type, expires_at, expired_at)`. |
| `rewards` | Reward catalogue: name, description, `points_cost`, fixed credit `value`, `min_spend`, `validity_days`, `is_active`. |
| `reward_redemptions` | Customer, reward snapshot, `points_spent`, issued coupon FK, `status` (ACTIVE/USED/EXPIRED), redeemed/expires timestamps. |
| `notifications` | In-app messages: user, type, title, message, link, `is_read`, timestamp. Index `(user_id, is_read, created_at)`. |
| `business_settings` | Key/value JSON per business, unique `(business_id, key)`, `updated_by`, `updated_at`. Typed/validated in `SETTINGS_DEFINITIONS`. |
| `testimonials` | Homepage review content: name, caption, quote, rating, featured/active, sort order. |
| `reviews` | Customer-submitted product/service reviews: customer, target type + id + name snapshot, rating (1–5), comment, status (PENDING/APPROVED/REJECTED), moderator + timestamp. Unique `(customer_id, target_type, target_id)`; only APPROVED rows are public. |
| `contact_messages` | Contact form inbox: name, email, phone, subject, message, status (NEW/READ/ARCHIVED), timestamp. |

## Index and constraint highlights

- **Uniqueness that protects invariants:** `users.email`, `product_variants.sku`, `orders.(customer_id, idempotency_key)`, `appointments.(customer_id, idempotency_key)`, `payments.reference`, `payments.transfer_reference`, `loyalty_transactions.(order_id, type)`, `loyalty_transactions.(appointment_id, type)`, `coupons.code`, `branches.(business_id, code)`, category/product/service slugs per business.
- **Query paths:** staff calendar range `(staff_id, start_at, end_at)`, orders by customer/date and status, payments by order/appointment/status/paid_at, audit logs by created_at and entity, loyalty by customer/date and expiry.
- **Foreign keys:** almost every relation is enforced by PostgreSQL foreign keys. Cascades are limited to child records that cannot exist alone (`refresh_tokens` on user delete, `customer_profiles`/`customer_addresses` on user delete, `staff_*` children on staff delete, `order_items`/`order_status_history` on order delete, `appointment_items` on appointment delete, `payment_audit_logs` on payment delete, membership ledger on membership delete). Core business histories are not cascaded from orders/appointments.

## Transaction boundaries

| Operation | Tables locked / written atomically |
| --- | --- |
| Register | `users`, `customer_profiles`, `memberships`, `audit_logs`, `notifications`. |
| Create hold | membership lock, staff-row locks, availability reads, `booking_holds`, `audit_logs` — READ COMMITTED. |
| Confirm appointment | membership lock, `booking_holds` lock, staff lock, availability revalidation, coupon lock, `appointments`, `appointment_items`, `appointment_status_history`, `booking_holds` update, `coupon_redemptions`, `reward_redemptions`, `payments`, `payment_audit_logs`, `notifications`, `audit_logs` — READ COMMITTED. |
| Place order | membership lock, idempotency check, variant locks, coupon lock, `orders`, `order_items`, `product_variants` (reserve), `inventory_movements`, `coupon_redemptions`, `reward_redemptions`, `order_status_history`, `payments`, `payment_audit_logs`, `notifications`, `audit_logs`. |
| Approve payment | payment lock, order/appointment lock, variant locks, payment + audit logs, order/appointment status/history, stock commit movements, notifications, global audit. |
| Refund payment | payment lock, refund sum, `refunds`, payment status/audit, order status/history and optional points reversal, appointment paid amount/optional cancellation, notifications, audit. |
| Cancel unpaid order | order lock, variant locks, reserved stock release, `inventory_movements`, open payments rejected, coupon/reward redemption release, order history, notifications, audit. |
| Redeem reward / adjust points / earn points | membership row lock, `memberships` update, `loyalty_transactions`, reward/coupon rows where relevant, notification, audit. |
| Manual inventory adjustment | variant row lock, negative-stock check, `product_variants` update, `inventory_movements`, audit. |
| Settings update | settings rows upsert + audit; cache invalidated after commit. |

## Time and timezone handling

- All `timestamptz` values are stored as UTC instants. The `pg` driver returns JavaScript `Date` objects, and Drizzle converts written `Date` values to UTC.
- Availability and seed dates are constructed as Bangkok local wall times and converted with Luxon (`DateTime.fromISO(date, { zone: 'Asia/Bangkok' })` → `.toUTC().toJSDate()`).
- Report queries convert range boundaries from Bangkok dates to UTC instants (`from 00:00:00+07:00` inclusive, `to+1 day 00:00:00+07:00` exclusive).
- Dashboard/report daily buckets use `Asia/Bangkok` calendar dates.
- Opening hours, store hours text and display dates are presented in `Asia/Bangkok`.

## Seeded data volume (clean seed)

| Entity | Count |
| --- | --- |
| Businesses / branches | 1 / 1 |
| Users | 48 (3 admin + 9 staff + 36 customers) |
| Staff profiles | 9 |
| Service categories / services | 5 / 12 |
| Product categories / products / variants | 5 / 28 / 30 |
| Appointments | 236 (mix of completed, confirmed, pending payment, cancelled, no-show) |
| Orders | 60 (mix of completed, paid, processing, ready, shipped, pending, cancelled, refunded) |
| Payments | 217 |
| Coupons / rewards | 5 public campaigns + seeded reward coupon / 3 rewards |
| Inventory movements | ~150 opening + order movements |
| Loyalty transactions | ~75 (earned, bonus credit, demo redemption) |

Exact counts depend on the deterministic logic in `apps/api/src/db/seed.ts` and the seed date; the seed is deterministic for a given date.

## Backup and restore

See [../operations/BACKUP_RESTORE.md](../operations/BACKUP_RESTORE.md).
