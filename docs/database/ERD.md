# Entity Relationship Diagram

The schema is defined in [`apps/api/src/db/schema.ts`](../../apps/api/src/db/schema.ts) and applied through SQL migrations in `apps/api/drizzle/` (PostgreSQL 18). UUID-style `varchar(36)` keys are used throughout. Timestamps are `timestamp(3) with time zone` (UTC instants). Payment slips are stored in `payments.slip_data` (`bytea`).

## Core identity, catalogue and scheduling

```mermaid
erDiagram
  BUSINESSES ||--o{ BRANCHES : has
  BUSINESSES ||--o{ USERS : employs_or_serves
  BUSINESSES ||--o{ BUSINESS_SETTINGS : configures
  BUSINESSES ||--o{ TESTIMONIALS : publishes
  BUSINESSES ||--o{ REVIEWS : receives
  USERS ||--o{ REVIEWS : writes
  BUSINESSES ||--o{ CONTACT_MESSAGES : receives
  BRANCHES ||--o{ USERS : hosts
  BRANCHES ||--o{ STAFF_PROFILES : staffs

  USERS ||--o{ REFRESH_TOKENS : sessions
  USERS ||--o| CUSTOMER_PROFILES : customer_profile
  USERS ||--o{ CUSTOMER_ADDRESSES : addresses
  USERS ||--o| STAFF_PROFILES : staff_profile
  USERS ||--o| MEMBERSHIPS : membership

  STAFF_PROFILES ||--o{ STAFF_SERVICES : delivers
  SERVICES ||--o{ STAFF_SERVICES : assigned_to
  STAFF_PROFILES ||--o{ STAFF_SCHEDULES : weekly_rota
  STAFF_PROFILES ||--o{ STAFF_BREAKS : breaks
  STAFF_PROFILES ||--o{ STAFF_TIME_OFF : leave_or_blocked

  SERVICE_CATEGORIES ||--o{ SERVICES : groups
  PRODUCT_CATEGORIES ||--o{ PRODUCTS : groups
  PRODUCTS ||--o{ PRODUCT_VARIANTS : variants
  PRODUCT_VARIANTS ||--o{ INVENTORY_MOVEMENTS : stock_ledger
  SUPPLIERS ||--o{ INVENTORY_MOVEMENTS : purchase_source
```

## Booking and payments

```mermaid
erDiagram
  USERS ||--o{ BOOKING_HOLDS : places
  STAFF_PROFILES ||--o{ BOOKING_HOLDS : held_for
  SERVICES ||--o{ BOOKING_HOLDS : for
  BOOKING_HOLDS ||--o| APPOINTMENTS : consumed_by

  USERS ||--o{ APPOINTMENTS : books
  STAFF_PROFILES ||--o{ APPOINTMENTS : serves
  SERVICES ||--o{ APPOINTMENTS : delivered_as
  APPOINTMENTS ||--o{ APPOINTMENT_ITEMS : snapshot
  APPOINTMENTS ||--o{ APPOINTMENT_STATUS_HISTORY : history
  COUPONS |o--o{ APPOINTMENTS : applied

  USERS ||--o{ ORDERS : places
  ORDERS ||--o{ ORDER_ITEMS : snapshot
  ORDERS ||--o{ ORDER_STATUS_HISTORY : history
  COUPONS |o--o{ ORDERS : applied

  USERS ||--o{ PAYMENTS : pays
  ORDERS |o--o{ PAYMENTS : paid_by
  APPOINTMENTS |o--o{ PAYMENTS : deposit_or_balance
  PAYMENTS ||--o{ PAYMENT_AUDIT_LOGS : transitions
  PAYMENTS ||--o{ REFUNDS : refunded_by
  ORDERS |o--o{ REFUNDS : refund_for
  APPOINTMENTS |o--o{ REFUNDS : refund_for
```

## Promotions, loyalty, notifications and audit

```mermaid
erDiagram
  BUSINESSES ||--o{ COUPONS : offers
  COUPONS ||--o{ COUPON_REDEMPTIONS : redeemed_as
  USERS ||--o{ COUPON_REDEMPTIONS : uses
  ORDERS |o--o{ COUPON_REDEMPTIONS : on_order
  APPOINTMENTS |o--o{ COUPON_REDEMPTIONS : on_appointment

  MEMBERSHIPS ||--o{ LOYALTY_TRANSACTIONS : ledger
  USERS ||--o{ LOYALTY_TRANSACTIONS : earns
  ORDERS |o--o{ LOYALTY_TRANSACTIONS : order_event
  APPOINTMENTS |o--o{ LOYALTY_TRANSACTIONS : appointment_event
  BUSINESSES ||--o{ REWARDS : catalogue
  REWARDS ||--o{ REWARD_REDEMPTIONS : redeemed_as
  USERS ||--o{ REWARD_REDEMPTIONS : redeems
  COUPONS ||--o| REWARD_REDEMPTIONS : issued_coupon

  USERS ||--o{ NOTIFICATIONS : receives
  BUSINESSES ||--o{ AUDIT_LOGS : records
  USERS |o--o{ AUDIT_LOGS : acts
```

## Relationship notes

- **Appointments and orders** reference customers and staff through `users.id` / `staff_profiles.id`; orders snapshot product details, and appointments snapshot the service name, duration and price so historical records survive catalogue edits.
- **Payments** can belong to an order (`order_id`) or an appointment (`appointment_id`), never both in practice. A rejected payment can be resubmitted once; approved payments accumulate `refunds`.
- **Coupon redemptions** link a coupon to a customer and either an order or an appointment. Deleting an order cascades its redemption rows; appointment redemptions are removed explicitly when an appointment is cancelled or expires.
- **Reward redemptions** point to the single-use coupon they issued, so the coupon code and status can be resolved.
- **Loyalty transactions** are append-only; unique `(order_id, type)` and `(appointment_id, type)` indexes prevent duplicate `EARN` rows.
- **Reviews** reference the customer (`customer_id`) and target a product or service polymorphically (`target_type` + `target_id`, with `target_name` snapshotted). Creation is gated server-side by a completed order containing the product or a completed appointment for the service; unique `(customer_id, target_type, target_id)` allows one review per target.
- **Inventory movements** store both `stock_before/after` and `reserved_before/after` so reservations, commitments, releases and manual adjustments are fully auditable.
- `coupons.target_id`, `refunds.order_id/appointment_id`, `audit_logs.entity_id`, `inventory_movements.reference_id` and `appointments.rescheduled_from_id` are polymorphic or weak references without SQL foreign keys, by design.

The full column-level definition, indexes and constraints are listed in [DATABASE_DESIGN.md](DATABASE_DESIGN.md).
