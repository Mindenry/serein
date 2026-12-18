import { sql } from 'drizzle-orm';
import {
  boolean,
  customType,
  date,
  decimal,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  time,
  timestamp,
  uniqueIndex,
  varchar,
} from 'drizzle-orm/pg-core';

const id = () => varchar('id', { length: 36 }).primaryKey();

/** Raw binary storage for uploaded payment slips. Slips live in the database so any stateless runtime can serve them. */
const bytea = customType<{ data: Buffer; driverData: Buffer }>({
  dataType() {
    return 'bytea';
  },
});
const createdAt = () => timestamp('created_at', { withTimezone: true, mode: 'date', precision: 3 }).notNull().default(sql`CURRENT_TIMESTAMP(3)`);
const updatedAt = () =>
  timestamp('updated_at', { withTimezone: true, mode: 'date', precision: 3 })
    .notNull()
    .default(sql`CURRENT_TIMESTAMP(3)`)
    .$onUpdateFn(() => new Date());

export const businesses = pgTable('businesses', {
  id: id(),
  name: varchar('name', { length: 160 }).notNull(),
  legalName: varchar('legal_name', { length: 200 }),
  timezone: varchar('timezone', { length: 64 }).notNull().default('Asia/Bangkok'),
  currency: varchar('currency', { length: 3 }).notNull().default('THB'),
  email: varchar('email', { length: 254 }).notNull(),
  phone: varchar('phone', { length: 30 }).notNull(),
  address: varchar('address', { length: 400 }).notNull(),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const branches = pgTable(
  'branches',
  {
    id: id(),
    businessId: varchar('business_id', { length: 36 }).notNull().references(() => businesses.id),
    name: varchar('name', { length: 160 }).notNull(),
    code: varchar('code', { length: 20 }).notNull(),
    address: varchar('address', { length: 400 }).notNull(),
    phone: varchar('phone', { length: 30 }).notNull(),
    email: varchar('email', { length: 254 }).notNull(),
    timezone: varchar('timezone', { length: 64 }).notNull().default('Asia/Bangkok'),
    isActive: boolean('is_active').notNull().default(true),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [uniqueIndex('branches_business_code_uq').on(t.businessId, t.code)],
);

export const users = pgTable(
  'users',
  {
    id: id(),
    businessId: varchar('business_id', { length: 36 }).notNull().references(() => businesses.id),
    branchId: varchar('branch_id', { length: 36 }).references(() => branches.id),
    email: varchar('email', { length: 254 }).notNull(),
    passwordHash: varchar('password_hash', { length: 255 }).notNull(),
    fullName: varchar('full_name', { length: 120 }).notNull(),
    phone: varchar('phone', { length: 30 }),
    role: text('role', { enum: ['SUPER_ADMIN', 'OWNER', 'MANAGER', 'RECEPTIONIST', 'STAFF', 'CUSTOMER'] }).notNull(),
    isActive: boolean('is_active').notNull().default(true),
    lastLoginAt: timestamp('last_login_at', { withTimezone: true, mode: 'date', precision: 3 }),
    /** Set when the address is confirmed by a verification link or a password reset. */
    emailVerifiedAt: timestamp('email_verified_at', { withTimezone: true, mode: 'date', precision: 3 }),
    /** Access tokens issued before this instant are rejected (password change, logout-all). */
    sessionInvalidBefore: timestamp('session_invalid_before', { withTimezone: true, mode: 'date', precision: 3 }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [uniqueIndex('users_email_uq').on(t.email), index('users_role_idx').on(t.role)],
);

export const refreshTokens = pgTable(
  'refresh_tokens',
  {
    id: id(),
    userId: varchar('user_id', { length: 36 }).notNull().references(() => users.id, { onDelete: 'cascade' }),
    familyId: varchar('family_id', { length: 36 }).notNull(),
    tokenHash: varchar('token_hash', { length: 64 }).notNull(),
    replacedByTokenId: varchar('replaced_by_token_id', { length: 36 }),
    expiresAt: timestamp('expires_at', { withTimezone: true, mode: 'date', precision: 3 }).notNull(),
    revokedAt: timestamp('revoked_at', { withTimezone: true, mode: 'date', precision: 3 }),
    ip: varchar('ip', { length: 64 }),
    userAgent: varchar('user_agent', { length: 300 }),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex('refresh_tokens_hash_uq').on(t.tokenHash),
    index('refresh_tokens_user_idx').on(t.userId),
    index('refresh_tokens_family_idx').on(t.familyId),
  ],
);

/** Single-use tokens for self-service flows (password reset, email verification). Only the SHA-256 hash is stored. */
export const authTokens = pgTable(
  'auth_tokens',
  {
    id: id(),
    userId: varchar('user_id', { length: 36 })
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    type: text('type', { enum: ['PASSWORD_RESET', 'EMAIL_VERIFY'] }).notNull(),
    tokenHash: varchar('token_hash', { length: 64 }).notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true, mode: 'date', precision: 3 }).notNull(),
    usedAt: timestamp('used_at', { withTimezone: true, mode: 'date', precision: 3 }),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex('auth_tokens_hash_uq').on(t.tokenHash), index('auth_tokens_user_idx').on(t.userId, t.type)],
);

export const customerProfiles = pgTable('customer_profiles', {
  id: id(),
  userId: varchar('user_id', { length: 36 }).notNull().references(() => users.id, { onDelete: 'cascade' }),
  dateOfBirth: date('date_of_birth', { mode: 'string' }),
  marketingOptIn: boolean('marketing_opt_in').notNull().default(false),
  notes: text('notes'),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [uniqueIndex('customer_profiles_user_uq').on(t.userId)]);

export const customerAddresses = pgTable(
  'customer_addresses',
  {
    id: id(),
    customerId: varchar('customer_id', { length: 36 }).notNull().references(() => users.id, { onDelete: 'cascade' }),
    label: varchar('label', { length: 40 }).notNull().default('Home'),
    recipientName: varchar('recipient_name', { length: 120 }).notNull(),
    phone: varchar('phone', { length: 30 }).notNull(),
    line1: varchar('line1', { length: 200 }).notNull(),
    line2: varchar('line2', { length: 200 }),
    subdistrict: varchar('subdistrict', { length: 100 }).notNull(),
    district: varchar('district', { length: 100 }).notNull(),
    province: varchar('province', { length: 100 }).notNull(),
    postalCode: varchar('postal_code', { length: 10 }).notNull(),
    isDefault: boolean('is_default').notNull().default(false),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index('customer_addresses_customer_idx').on(t.customerId)],
);

export const staffProfiles = pgTable('staff_profiles', {
  id: id(),
  userId: varchar('user_id', { length: 36 }).notNull().references(() => users.id, { onDelete: 'cascade' }),
  businessId: varchar('business_id', { length: 36 }).notNull().references(() => businesses.id),
  branchId: varchar('branch_id', { length: 36 }).notNull().references(() => branches.id),
  displayName: varchar('display_name', { length: 120 }).notNull(),
  title: varchar('title', { length: 100 }).notNull(),
  bio: text('bio'),
  specialties: jsonb('specialties').$type<string[]>().notNull().default([]),
  color: varchar('color', { length: 7 }).notNull().default('#294C3D'),
  isBookable: boolean('is_bookable').notNull().default(true),
  isActive: boolean('is_active').notNull().default(true),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [
  uniqueIndex('staff_profiles_user_uq').on(t.userId),
  index('staff_profiles_branch_idx').on(t.branchId),
]);

export const staffServices = pgTable(
  'staff_services',
  {
    staffId: varchar('staff_id', { length: 36 }).notNull().references(() => staffProfiles.id, { onDelete: 'cascade' }),
    serviceId: varchar('service_id', { length: 36 }).notNull().references(() => services.id, { onDelete: 'cascade' }),
  },
  (t) => [primaryKey({ columns: [t.staffId, t.serviceId] })],
);

export const staffSchedules = pgTable(
  'staff_schedules',
  {
    id: id(),
    staffId: varchar('staff_id', { length: 36 }).notNull().references(() => staffProfiles.id, { onDelete: 'cascade' }),
    dayOfWeek: integer('day_of_week').notNull(),
    startTime: time('start_time').notNull(),
    endTime: time('end_time').notNull(),
    isActive: boolean('is_active').notNull().default(true),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index('staff_schedules_staff_day_idx').on(t.staffId, t.dayOfWeek)],
);

export const staffBreaks = pgTable(
  'staff_breaks',
  {
    id: id(),
    staffId: varchar('staff_id', { length: 36 }).notNull().references(() => staffProfiles.id, { onDelete: 'cascade' }),
    dayOfWeek: integer('day_of_week').notNull(),
    startTime: time('start_time').notNull(),
    endTime: time('end_time').notNull(),
    label: varchar('label', { length: 80 }),
    createdAt: createdAt(),
  },
  (t) => [index('staff_breaks_staff_day_idx').on(t.staffId, t.dayOfWeek)],
);

export const staffTimeOff = pgTable(
  'staff_time_off',
  {
    id: id(),
    staffId: varchar('staff_id', { length: 36 }).notNull().references(() => staffProfiles.id, { onDelete: 'cascade' }),
    startAt: timestamp('start_at', { withTimezone: true, mode: 'date', precision: 3 }).notNull(),
    endAt: timestamp('end_at', { withTimezone: true, mode: 'date', precision: 3 }).notNull(),
    type: text('type', { enum: ['LEAVE', 'BLOCKED', 'TRAINING'] }).notNull(),
    status: text('status', { enum: ['PENDING', 'APPROVED', 'REJECTED'] }).notNull().default('PENDING'),
    reason: varchar('reason', { length: 500 }).notNull(),
    reviewNote: varchar('review_note', { length: 300 }),
    reviewedBy: varchar('reviewed_by', { length: 36 }).references(() => users.id),
    reviewedAt: timestamp('reviewed_at', { withTimezone: true, mode: 'date', precision: 3 }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index('staff_time_off_staff_range_idx').on(t.staffId, t.startAt, t.endAt), index('staff_time_off_status_idx').on(t.status)],
);

export const serviceCategories = pgTable(
  'service_categories',
  {
    id: id(),
    businessId: varchar('business_id', { length: 36 }).notNull().references(() => businesses.id),
    name: varchar('name', { length: 100 }).notNull(),
    slug: varchar('slug', { length: 120 }).notNull(),
    description: varchar('description', { length: 500 }),
    imageUrl: varchar('image_url', { length: 500 }),
    sortOrder: integer('sort_order').notNull().default(0),
    isActive: boolean('is_active').notNull().default(true),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [uniqueIndex('service_categories_business_slug_uq').on(t.businessId, t.slug)],
);

export const services = pgTable(
  'services',
  {
    id: id(),
    businessId: varchar('business_id', { length: 36 }).notNull().references(() => businesses.id),
    categoryId: varchar('category_id', { length: 36 }).notNull().references(() => serviceCategories.id),
    name: varchar('name', { length: 160 }).notNull(),
    slug: varchar('slug', { length: 160 }).notNull(),
    shortDescription: varchar('short_description', { length: 300 }).notNull(),
    description: text('description').notNull(),
    imageUrl: varchar('image_url', { length: 500 }),
    durationMinutes: integer('duration_minutes').notNull(),
    bufferMinutes: integer('buffer_minutes').notNull().default(15),
    price: decimal('price', { precision: 12, scale: 2 }).notNull(),
    depositAmount: decimal('deposit_amount', { precision: 12, scale: 2 }).notNull().default('0.00'),
    isActive: boolean('is_active').notNull().default(true),
    isFeatured: boolean('is_featured').notNull().default(false),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex('services_business_slug_uq').on(t.businessId, t.slug),
    index('services_category_idx').on(t.categoryId),
  ],
);

export const productCategories = pgTable(
  'product_categories',
  {
    id: id(),
    businessId: varchar('business_id', { length: 36 }).notNull().references(() => businesses.id),
    name: varchar('name', { length: 100 }).notNull(),
    slug: varchar('slug', { length: 120 }).notNull(),
    description: varchar('description', { length: 500 }),
    imageUrl: varchar('image_url', { length: 500 }),
    sortOrder: integer('sort_order').notNull().default(0),
    isActive: boolean('is_active').notNull().default(true),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [uniqueIndex('product_categories_business_slug_uq').on(t.businessId, t.slug)],
);

export const products = pgTable(
  'products',
  {
    id: id(),
    businessId: varchar('business_id', { length: 36 }).notNull().references(() => businesses.id),
    categoryId: varchar('category_id', { length: 36 }).notNull().references(() => productCategories.id),
    name: varchar('name', { length: 180 }).notNull(),
    slug: varchar('slug', { length: 180 }).notNull(),
    shortDescription: varchar('short_description', { length: 300 }).notNull(),
    description: text('description').notNull(),
    imageUrl: varchar('image_url', { length: 500 }),
    ingredients: text('ingredients'),
    howToUse: text('how_to_use'),
    isFeatured: boolean('is_featured').notNull().default(false),
    isActive: boolean('is_active').notNull().default(true),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex('products_business_slug_uq').on(t.businessId, t.slug),
    index('products_category_idx').on(t.categoryId),
    index('products_featured_idx').on(t.isFeatured, t.isActive),
  ],
);

export const productVariants = pgTable(
  'product_variants',
  {
    id: id(),
    productId: varchar('product_id', { length: 36 }).notNull().references(() => products.id, { onDelete: 'cascade' }),
    name: varchar('name', { length: 100 }).notNull(),
    sku: varchar('sku', { length: 60 }).notNull(),
    barcode: varchar('barcode', { length: 60 }),
    costPrice: decimal('cost_price', { precision: 12, scale: 2 }).notNull(),
    sellingPrice: decimal('selling_price', { precision: 12, scale: 2 }).notNull(),
    stockQuantity: integer('stock_quantity').notNull().default(0),
    reservedQuantity: integer('reserved_quantity').notNull().default(0),
    lowStockThreshold: integer('low_stock_threshold').notNull().default(5),
    isActive: boolean('is_active').notNull().default(true),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex('product_variants_sku_uq').on(t.sku),
    index('product_variants_product_idx').on(t.productId),
  ],
);

export const suppliers = pgTable('suppliers', {
  id: id(),
  businessId: varchar('business_id', { length: 36 }).notNull().references(() => businesses.id),
  name: varchar('name', { length: 140 }).notNull(),
  contactName: varchar('contact_name', { length: 120 }),
  email: varchar('email', { length: 254 }),
  phone: varchar('phone', { length: 40 }),
  address: varchar('address', { length: 300 }),
  notes: varchar('notes', { length: 500 }),
  isActive: boolean('is_active').notNull().default(true),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const inventoryMovements = pgTable(
  'inventory_movements',
  {
    id: id(),
    variantId: varchar('variant_id', { length: 36 }).notNull().references(() => productVariants.id),
    type: text('type', { enum: ['PURCHASE_IN', 'SALE_OUT', 'RETURN_IN', 'ADJUSTMENT', 'RESERVED', 'RELEASED'] }).notNull(),
    quantity: integer('quantity').notNull(),
    reservedDelta: integer('reserved_delta').notNull().default(0),
    stockBefore: integer('stock_before').notNull(),
    stockAfter: integer('stock_after').notNull(),
    reservedBefore: integer('reserved_before').notNull(),
    reservedAfter: integer('reserved_after').notNull(),
    referenceType: varchar('reference_type', { length: 40 }),
    referenceId: varchar('reference_id', { length: 36 }),
    note: varchar('note', { length: 400 }),
    supplierId: varchar('supplier_id', { length: 36 }).references(() => suppliers.id),
    createdBy: varchar('created_by', { length: 36 }).references(() => users.id),
    createdAt: createdAt(),
  },
  (t) => [
    index('inventory_movements_variant_idx').on(t.variantId, t.createdAt),
    index('inventory_movements_reference_idx').on(t.referenceType, t.referenceId),
  ],
);

export const coupons = pgTable(
  'coupons',
  {
    id: id(),
    businessId: varchar('business_id', { length: 36 }).notNull().references(() => businesses.id),
    code: varchar('code', { length: 40 }).notNull(),
    name: varchar('name', { length: 140 }).notNull(),
    description: varchar('description', { length: 500 }),
    type: text('type', { enum: ['PERCENTAGE', 'FIXED_AMOUNT'] }).notNull(),
    value: decimal('value', { precision: 12, scale: 2 }).notNull(),
    minSpend: decimal('min_spend', { precision: 12, scale: 2 }).notNull().default('0.00'),
    maxDiscount: decimal('max_discount', { precision: 12, scale: 2 }),
    scope: text('scope', { enum: ['ALL', 'PRODUCT', 'SERVICE'] }).notNull().default('ALL'),
    targetId: varchar('target_id', { length: 36 }),
    startsAt: timestamp('starts_at', { withTimezone: true, mode: 'date', precision: 3 }).notNull(),
    endsAt: timestamp('ends_at', { withTimezone: true, mode: 'date', precision: 3 }).notNull(),
    usageLimit: integer('usage_limit'),
    perCustomerLimit: integer('per_customer_limit'),
    membershipOnly: boolean('membership_only').notNull().default(false),
    isActive: boolean('is_active').notNull().default(true),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [uniqueIndex('coupons_code_uq').on(t.code), index('coupons_active_range_idx').on(t.isActive, t.startsAt, t.endsAt)],
);

export const orders = pgTable(
  'orders',
  {
    id: id(),
    businessId: varchar('business_id', { length: 36 }).notNull().references(() => businesses.id),
    branchId: varchar('branch_id', { length: 36 }).notNull().references(() => branches.id),
    orderNumber: varchar('order_number', { length: 40 }).notNull(),
    customerId: varchar('customer_id', { length: 36 }).notNull().references(() => users.id),
    status: text('status', { enum: [ 'PENDING_PAYMENT', 'PAID', 'PROCESSING', 'READY_FOR_PICKUP', 'SHIPPED', 'COMPLETED', 'CANCELLED', 'REFUNDED', ] })
      .notNull()
      .default('PENDING_PAYMENT'),
    fulfillmentType: text('fulfillment_type', { enum: ['DELIVERY', 'PICKUP'] }).notNull(),
    subtotal: decimal('subtotal', { precision: 12, scale: 2 }).notNull(),
    discountTotal: decimal('discount_total', { precision: 12, scale: 2 }).notNull().default('0.00'),
    shippingTotal: decimal('shipping_total', { precision: 12, scale: 2 }).notNull().default('0.00'),
    total: decimal('total', { precision: 12, scale: 2 }).notNull(),
    couponId: varchar('coupon_id', { length: 36 }).references(() => coupons.id),
    couponCode: varchar('coupon_code', { length: 40 }),
    shippingAddress: jsonb('shipping_address').$type<Record<string, string>>(),
    customerNote: varchar('customer_note', { length: 500 }),
    idempotencyKey: varchar('idempotency_key', { length: 100 }),
    placedAt: timestamp('placed_at', { withTimezone: true, mode: 'date', precision: 3 }).notNull().default(sql`CURRENT_TIMESTAMP(3)`),
    paidAt: timestamp('paid_at', { withTimezone: true, mode: 'date', precision: 3 }),
    completedAt: timestamp('completed_at', { withTimezone: true, mode: 'date', precision: 3 }),
    cancelledAt: timestamp('cancelled_at', { withTimezone: true, mode: 'date', precision: 3 }),
    cancelReason: varchar('cancel_reason', { length: 500 }),
    pointsAwardedAt: timestamp('points_awarded_at', { withTimezone: true, mode: 'date', precision: 3 }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex('orders_number_uq').on(t.orderNumber),
    uniqueIndex('orders_customer_idempotency_uq').on(t.customerId, t.idempotencyKey),
    index('orders_customer_idx').on(t.customerId, t.createdAt),
    index('orders_status_idx').on(t.status),
    index('orders_paid_at_idx').on(t.paidAt),
  ],
);

export const orderItems = pgTable(
  'order_items',
  {
    id: id(),
    orderId: varchar('order_id', { length: 36 }).notNull().references(() => orders.id, { onDelete: 'cascade' }),
    productId: varchar('product_id', { length: 36 }).notNull(),
    variantId: varchar('variant_id', { length: 36 }).notNull(),
    productName: varchar('product_name', { length: 180 }).notNull(),
    variantName: varchar('variant_name', { length: 100 }).notNull(),
    sku: varchar('sku', { length: 60 }).notNull(),
    imageUrl: varchar('image_url', { length: 500 }),
    unitPrice: decimal('unit_price', { precision: 12, scale: 2 }).notNull(),
    quantity: integer('quantity').notNull(),
    lineTotal: decimal('line_total', { precision: 12, scale: 2 }).notNull(),
  },
  (t) => [index('order_items_order_idx').on(t.orderId), index('order_items_variant_idx').on(t.variantId)],
);

export const orderStatusHistory = pgTable(
  'order_status_history',
  {
    id: id(),
    orderId: varchar('order_id', { length: 36 }).notNull().references(() => orders.id, { onDelete: 'cascade' }),
    fromStatus: varchar('from_status', { length: 30 }),
    toStatus: varchar('to_status', { length: 30 }).notNull(),
    note: varchar('note', { length: 500 }),
    changedBy: varchar('changed_by', { length: 36 }).references(() => users.id),
    createdAt: createdAt(),
  },
  (t) => [index('order_status_history_order_idx').on(t.orderId)],
);

export const couponRedemptions = pgTable(
  'coupon_redemptions',
  {
    id: id(),
    couponId: varchar('coupon_id', { length: 36 }).notNull().references(() => coupons.id),
    customerId: varchar('customer_id', { length: 36 }).notNull().references(() => users.id),
    orderId: varchar('order_id', { length: 36 }).references(() => orders.id, { onDelete: 'cascade' }),
    appointmentId: varchar('appointment_id', { length: 36 }),
    discountAmount: decimal('discount_amount', { precision: 12, scale: 2 }).notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    index('coupon_redemptions_coupon_customer_idx').on(t.couponId, t.customerId),
    index('coupon_redemptions_order_idx').on(t.orderId),
    index('coupon_redemptions_appointment_idx').on(t.appointmentId),
  ],
);

export const appointmentStatusHistory = pgTable(
  'appointment_status_history',
  {
    id: id(),
    appointmentId: varchar('appointment_id', { length: 36 }).notNull(),
    fromStatus: varchar('from_status', { length: 30 }),
    toStatus: varchar('to_status', { length: 30 }).notNull(),
    note: varchar('note', { length: 500 }),
    changedBy: varchar('changed_by', { length: 36 }).references(() => users.id),
    createdAt: createdAt(),
  },
  (t) => [index('appointment_status_history_appt_idx').on(t.appointmentId)],
);

export const appointments = pgTable(
  'appointments',
  {
    id: id(),
    businessId: varchar('business_id', { length: 36 }).notNull().references(() => businesses.id),
    branchId: varchar('branch_id', { length: 36 }).notNull().references(() => branches.id),
    appointmentNumber: varchar('appointment_number', { length: 40 }).notNull(),
    customerId: varchar('customer_id', { length: 36 }).notNull().references(() => users.id),
    staffId: varchar('staff_id', { length: 36 }).notNull().references(() => staffProfiles.id),
    serviceId: varchar('service_id', { length: 36 }).notNull().references(() => services.id),
    serviceName: varchar('service_name', { length: 160 }).notNull(),
    durationMinutes: integer('duration_minutes').notNull(),
    bufferMinutes: integer('buffer_minutes').notNull(),
    startAt: timestamp('start_at', { withTimezone: true, mode: 'date', precision: 3 }).notNull(),
    endAt: timestamp('end_at', { withTimezone: true, mode: 'date', precision: 3 }).notNull(),
    bufferEndAt: timestamp('buffer_end_at', { withTimezone: true, mode: 'date', precision: 3 }).notNull(),
    status: text('status', { enum: [ 'PENDING_PAYMENT', 'PENDING_CONFIRMATION', 'CONFIRMED', 'CHECKED_IN', 'IN_SERVICE', 'COMPLETED', 'CANCELLED', 'NO_SHOW', 'EXPIRED', ] })
      .notNull()
      .default('PENDING_PAYMENT'),
    price: decimal('price', { precision: 12, scale: 2 }).notNull(),
    discountAmount: decimal('discount_amount', { precision: 12, scale: 2 }).notNull().default('0.00'),
    totalAmount: decimal('total_amount', { precision: 12, scale: 2 }).notNull(),
    depositAmount: decimal('deposit_amount', { precision: 12, scale: 2 }).notNull().default('0.00'),
    paidAmount: decimal('paid_amount', { precision: 12, scale: 2 }).notNull().default('0.00'),
    couponId: varchar('coupon_id', { length: 36 }).references(() => coupons.id),
    couponCode: varchar('coupon_code', { length: 40 }),
    customerNotes: varchar('customer_notes', { length: 500 }),
    internalNotes: varchar('internal_notes', { length: 500 }),
    holdId: varchar('hold_id', { length: 36 }),
    idempotencyKey: varchar('idempotency_key', { length: 100 }),
    paymentDueAt: timestamp('payment_due_at', { withTimezone: true, mode: 'date', precision: 3 }),
    reminderSentAt: timestamp('reminder_sent_at', { withTimezone: true, mode: 'date', precision: 3 }),
    checkedInAt: timestamp('checked_in_at', { withTimezone: true, mode: 'date', precision: 3 }),
    startedAt: timestamp('started_at', { withTimezone: true, mode: 'date', precision: 3 }),
    completedAt: timestamp('completed_at', { withTimezone: true, mode: 'date', precision: 3 }),
    cancelledAt: timestamp('cancelled_at', { withTimezone: true, mode: 'date', precision: 3 }),
    cancelReason: varchar('cancel_reason', { length: 500 }),
    rescheduledFromId: varchar('rescheduled_from_id', { length: 36 }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex('appointments_number_uq').on(t.appointmentNumber),
    uniqueIndex('appointments_customer_idempotency_uq').on(t.customerId, t.idempotencyKey),
    index('appointments_staff_range_idx').on(t.staffId, t.startAt, t.endAt),
    index('appointments_customer_idx').on(t.customerId, t.startAt),
    index('appointments_status_idx').on(t.status),
    index('appointments_start_idx').on(t.startAt),
  ],
);

export const appointmentItems = pgTable(
  'appointment_items',
  {
    id: id(),
    appointmentId: varchar('appointment_id', { length: 36 }).notNull().references(() => appointments.id, { onDelete: 'cascade' }),
    itemType: text('item_type', { enum: ['SERVICE'] }).notNull().default('SERVICE'),
    serviceId: varchar('service_id', { length: 36 }).notNull(),
    name: varchar('name', { length: 180 }).notNull(),
    durationMinutes: integer('duration_minutes').notNull(),
    unitPrice: decimal('unit_price', { precision: 12, scale: 2 }).notNull(),
    quantity: integer('quantity').notNull().default(1),
    lineTotal: decimal('line_total', { precision: 12, scale: 2 }).notNull(),
  },
  (t) => [index('appointment_items_appointment_idx').on(t.appointmentId)],
);

export const bookingHolds = pgTable(
  'booking_holds',
  {
    id: id(),
    businessId: varchar('business_id', { length: 36 }).notNull().references(() => businesses.id),
    branchId: varchar('branch_id', { length: 36 }).notNull().references(() => branches.id),
    customerId: varchar('customer_id', { length: 36 }).notNull().references(() => users.id),
    staffId: varchar('staff_id', { length: 36 }).notNull().references(() => staffProfiles.id),
    serviceId: varchar('service_id', { length: 36 }).notNull().references(() => services.id),
    startAt: timestamp('start_at', { withTimezone: true, mode: 'date', precision: 3 }).notNull(),
    endAt: timestamp('end_at', { withTimezone: true, mode: 'date', precision: 3 }).notNull(),
    bufferEndAt: timestamp('buffer_end_at', { withTimezone: true, mode: 'date', precision: 3 }).notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true, mode: 'date', precision: 3 }).notNull(),
    status: text('status', { enum: ['ACTIVE', 'CONSUMED', 'EXPIRED', 'RELEASED'] }).notNull().default('ACTIVE'),
    idempotencyKey: varchar('idempotency_key', { length: 100 }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index('booking_holds_staff_range_idx').on(t.staffId, t.startAt, t.endAt, t.status),
    index('booking_holds_expiry_idx').on(t.status, t.expiresAt),
    uniqueIndex('booking_holds_customer_idempotency_uq').on(t.customerId, t.idempotencyKey),
  ],
);

export const payments = pgTable(
  'payments',
  {
    id: id(),
    businessId: varchar('business_id', { length: 36 }).notNull().references(() => businesses.id),
    branchId: varchar('branch_id', { length: 36 }).notNull().references(() => branches.id),
    paymentNumber: varchar('payment_number', { length: 40 }).notNull(),
    customerId: varchar('customer_id', { length: 36 }).notNull().references(() => users.id),
    orderId: varchar('order_id', { length: 36 }).references(() => orders.id),
    appointmentId: varchar('appointment_id', { length: 36 }).references(() => appointments.id),
    purpose: text('purpose', { enum: ['ORDER', 'DEPOSIT', 'BALANCE'] }).notNull(),
    method: text('method', { enum: ['PROMPTPAY_QR', 'BANK_TRANSFER', 'SANDBOX_CARD'] }).notNull(),
    provider: varchar('provider', { length: 40 }).notNull().default('sandbox'),
    status: text('status', { enum: ['PENDING', 'SUBMITTED', 'APPROVED', 'REJECTED', 'REFUNDED', 'PARTIALLY_REFUNDED'] })
      .notNull()
      .default('PENDING'),
    amount: decimal('amount', { precision: 12, scale: 2 }).notNull(),
    currency: varchar('currency', { length: 3 }).notNull().default('THB'),
    reference: varchar('reference', { length: 60 }).notNull(),
    transferReference: varchar('transfer_reference', { length: 100 }),
    qrPayload: text('qr_payload'),
    slipFile: varchar('slip_file', { length: 255 }),
    slipMime: varchar('slip_mime', { length: 80 }),
    slipOriginalName: varchar('slip_original_name', { length: 255 }),
    slipData: bytea('slip_data'),
    customerNote: varchar('customer_note', { length: 300 }),
    submittedAt: timestamp('submitted_at', { withTimezone: true, mode: 'date', precision: 3 }),
    reviewedBy: varchar('reviewed_by', { length: 36 }).references(() => users.id),
    reviewedAt: timestamp('reviewed_at', { withTimezone: true, mode: 'date', precision: 3 }),
    rejectionReason: varchar('rejection_reason', { length: 500 }),
    paidAt: timestamp('paid_at', { withTimezone: true, mode: 'date', precision: 3 }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex('payments_number_uq').on(t.paymentNumber),
    uniqueIndex('payments_reference_uq').on(t.reference),
    uniqueIndex('payments_transfer_reference_uq').on(t.transferReference),
    index('payments_order_idx').on(t.orderId),
    index('payments_appointment_idx').on(t.appointmentId),
    index('payments_status_idx').on(t.status),
    index('payments_paid_at_idx').on(t.paidAt),
  ],
);

export const paymentAuditLogs = pgTable(
  'payment_audit_logs',
  {
    id: id(),
    paymentId: varchar('payment_id', { length: 36 }).notNull().references(() => payments.id, { onDelete: 'cascade' }),
    action: varchar('action', { length: 60 }).notNull(),
    fromStatus: varchar('from_status', { length: 30 }),
    toStatus: varchar('to_status', { length: 30 }),
    actorId: varchar('actor_id', { length: 36 }).references(() => users.id),
    metadata: jsonb('metadata').$type<Record<string, unknown>>(),
    createdAt: createdAt(),
  },
  (t) => [index('payment_audit_logs_payment_idx').on(t.paymentId, t.createdAt)],
);

export const refunds = pgTable(
  'refunds',
  {
    id: id(),
    paymentId: varchar('payment_id', { length: 36 }).notNull().references(() => payments.id),
    orderId: varchar('order_id', { length: 36 }).references(() => orders.id),
    appointmentId: varchar('appointment_id', { length: 36 }).references(() => appointments.id),
    amount: decimal('amount', { precision: 12, scale: 2 }).notNull(),
    reason: varchar('reason', { length: 500 }).notNull(),
    status: text('status', { enum: ['COMPLETED', 'REJECTED'] }).notNull().default('COMPLETED'),
    requestedBy: varchar('requested_by', { length: 36 }).references(() => users.id),
    processedBy: varchar('processed_by', { length: 36 }).references(() => users.id),
    createdAt: createdAt(),
    processedAt: timestamp('processed_at', { withTimezone: true, mode: 'date', precision: 3 }),
  },
  (t) => [index('refunds_payment_idx').on(t.paymentId), index('refunds_order_idx').on(t.orderId)],
);

export const memberships = pgTable('memberships', {
  id: id(),
  customerId: varchar('customer_id', { length: 36 }).notNull().references(() => users.id, { onDelete: 'cascade' }),
  tier: text('tier', { enum: ['MEMBER', 'SILVER', 'GOLD'] }).notNull().default('MEMBER'),
  pointsBalance: integer('points_balance').notNull().default(0),
  lifetimePoints: integer('lifetime_points').notNull().default(0),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [uniqueIndex('memberships_customer_uq').on(t.customerId)]);

export const rewards = pgTable('rewards', {
  id: id(),
  businessId: varchar('business_id', { length: 36 }).notNull().references(() => businesses.id),
  name: varchar('name', { length: 140 }).notNull(),
  description: varchar('description', { length: 500 }).notNull(),
  pointsCost: integer('points_cost').notNull(),
  value: decimal('value', { precision: 12, scale: 2 }).notNull(),
  minSpend: decimal('min_spend', { precision: 12, scale: 2 }).notNull().default('0.00'),
  validityDays: integer('validity_days').notNull().default(30),
  isActive: boolean('is_active').notNull().default(true),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const rewardRedemptions = pgTable(
  'reward_redemptions',
  {
    id: id(),
    customerId: varchar('customer_id', { length: 36 }).notNull().references(() => users.id),
    rewardId: varchar('reward_id', { length: 36 }).notNull().references(() => rewards.id),
    rewardName: varchar('reward_name', { length: 140 }).notNull(),
    pointsSpent: integer('points_spent').notNull(),
    couponId: varchar('coupon_id', { length: 36 }).notNull().references(() => coupons.id),
    status: text('status', { enum: ['ACTIVE', 'USED', 'EXPIRED'] }).notNull().default('ACTIVE'),
    redeemedAt: timestamp('redeemed_at', { withTimezone: true, mode: 'date', precision: 3 }).notNull().default(sql`CURRENT_TIMESTAMP(3)`),
    expiresAt: timestamp('expires_at', { withTimezone: true, mode: 'date', precision: 3 }).notNull(),
  },
  (t) => [index('reward_redemptions_customer_idx').on(t.customerId, t.redeemedAt)],
);

export const loyaltyTransactions = pgTable(
  'loyalty_transactions',
  {
    id: id(),
    membershipId: varchar('membership_id', { length: 36 }).notNull().references(() => memberships.id, { onDelete: 'cascade' }),
    customerId: varchar('customer_id', { length: 36 }).notNull().references(() => users.id, { onDelete: 'cascade' }),
    type: text('type', { enum: ['EARN', 'REDEEM', 'ADJUST', 'EXPIRE', 'REVERSAL'] }).notNull(),
    points: integer('points').notNull(),
    orderId: varchar('order_id', { length: 36 }).references(() => orders.id),
    appointmentId: varchar('appointment_id', { length: 36 }).references(() => appointments.id),
    description: varchar('description', { length: 300 }).notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true, mode: 'date', precision: 3 }),
    expiredAt: timestamp('expired_at', { withTimezone: true, mode: 'date', precision: 3 }),
    createdBy: varchar('created_by', { length: 36 }).references(() => users.id),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex('loyalty_order_type_uq').on(t.orderId, t.type),
    uniqueIndex('loyalty_appointment_type_uq').on(t.appointmentId, t.type),
    index('loyalty_customer_idx').on(t.customerId, t.createdAt),
    index('loyalty_expiry_idx').on(t.type, t.expiresAt, t.expiredAt),
  ],
);

export const notifications = pgTable(
  'notifications',
  {
    id: id(),
    userId: varchar('user_id', { length: 36 }).notNull().references(() => users.id, { onDelete: 'cascade' }),
    type: varchar('type', { length: 60 }).notNull(),
    title: varchar('title', { length: 160 }).notNull(),
    message: varchar('message', { length: 500 }).notNull(),
    link: varchar('link', { length: 255 }),
    isRead: boolean('is_read').notNull().default(false),
    createdAt: createdAt(),
  },
  (t) => [index('notifications_user_idx').on(t.userId, t.isRead, t.createdAt)],
);

export const auditLogs = pgTable(
  'audit_logs',
  {
    id: id(),
    businessId: varchar('business_id', { length: 36 }).notNull().references(() => businesses.id),
    actorId: varchar('actor_id', { length: 36 }).references(() => users.id),
    actorEmail: varchar('actor_email', { length: 254 }),
    action: varchar('action', { length: 80 }).notNull(),
    entityType: varchar('entity_type', { length: 60 }).notNull(),
    entityId: varchar('entity_id', { length: 36 }),
    summary: varchar('summary', { length: 400 }),
    before: jsonb('before').$type<Record<string, unknown>>(),
    after: jsonb('after').$type<Record<string, unknown>>(),
    ip: varchar('ip', { length: 64 }),
    userAgent: varchar('user_agent', { length: 300 }),
    createdAt: createdAt(),
  },
  (t) => [index('audit_logs_created_idx').on(t.createdAt), index('audit_logs_entity_idx').on(t.entityType, t.entityId)],
);

export const businessSettings = pgTable(
  'business_settings',
  {
    id: id(),
    businessId: varchar('business_id', { length: 36 }).notNull().references(() => businesses.id),
    key: varchar('key', { length: 80 }).notNull(),
    value: jsonb('value').$type<unknown>().notNull(),
    updatedBy: varchar('updated_by', { length: 36 }).references(() => users.id),
    updatedAt: updatedAt(),
  },
  (t) => [uniqueIndex('business_settings_business_key_uq').on(t.businessId, t.key)],
);

export const testimonials = pgTable('testimonials', {
  id: id(),
  businessId: varchar('business_id', { length: 36 }).notNull().references(() => businesses.id),
  customerName: varchar('customer_name', { length: 100 }).notNull(),
  caption: varchar('caption', { length: 140 }),
  quote: varchar('quote', { length: 700 }).notNull(),
  rating: integer('rating').notNull().default(5),
  isFeatured: boolean('is_featured').notNull().default(true),
  isActive: boolean('is_active').notNull().default(true),
  sortOrder: integer('sort_order').notNull().default(0),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

/**
 * Customer-submitted reviews of products and services. Creation is gated by a
 * completed order or appointment and lands in PENDING; only APPROVED rows are
 * ever returned by the public endpoint. One review per customer per target.
 */
export const reviews = pgTable(
  'reviews',
  {
    id: id(),
    businessId: varchar('business_id', { length: 36 }).notNull().references(() => businesses.id),
    customerId: varchar('customer_id', { length: 36 })
      .notNull()
      .references(() => users.id),
    targetType: text('target_type', { enum: ['PRODUCT', 'SERVICE'] }).notNull(),
    targetId: varchar('target_id', { length: 36 }).notNull(),
    targetName: varchar('target_name', { length: 180 }).notNull(),
    rating: integer('rating').notNull(),
    comment: varchar('comment', { length: 1000 }).notNull(),
    status: text('status', { enum: ['PENDING', 'APPROVED', 'REJECTED'] })
      .notNull()
      .default('PENDING'),
    moderatedBy: varchar('moderated_by', { length: 36 }).references(() => users.id),
    moderatedAt: timestamp('moderated_at', { withTimezone: true, mode: 'date', precision: 3 }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex('reviews_customer_target_uq').on(t.customerId, t.targetType, t.targetId),
    index('reviews_target_idx').on(t.targetType, t.targetId, t.status),
    index('reviews_status_idx').on(t.status),
  ],
);

export const contactMessages = pgTable(
  'contact_messages',
  {
    id: id(),
    businessId: varchar('business_id', { length: 36 }).notNull().references(() => businesses.id),
    name: varchar('name', { length: 120 }).notNull(),
    email: varchar('email', { length: 254 }).notNull(),
    phone: varchar('phone', { length: 30 }),
    subject: varchar('subject', { length: 160 }).notNull(),
    message: text('message').notNull(),
    status: text('status', { enum: ['NEW', 'READ', 'ARCHIVED'] }).notNull().default('NEW'),
    createdAt: createdAt(),
  },
  (t) => [index('contact_messages_status_idx').on(t.status, t.createdAt)],
);
