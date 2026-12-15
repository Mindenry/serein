import { sql } from 'drizzle-orm';
import {
  boolean,
  char,
  date,
  datetime,
  decimal,
  index,
  int,
  json,
  mysqlEnum,
  mysqlTable,
  primaryKey,
  text,
  time,
  uniqueIndex,
  varchar,
} from 'drizzle-orm/mysql-core';

const id = () => char('id', { length: 36 }).primaryKey();
const createdAt = () => datetime('created_at', { mode: 'date', fsp: 3 }).notNull().default(sql`CURRENT_TIMESTAMP(3)`);
const updatedAt = () =>
  datetime('updated_at', { mode: 'date', fsp: 3 })
    .notNull()
    .default(sql`CURRENT_TIMESTAMP(3)`)
    .$onUpdateFn(() => new Date());

export const businesses = mysqlTable('businesses', {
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

export const branches = mysqlTable(
  'branches',
  {
    id: id(),
    businessId: char('business_id', { length: 36 }).notNull().references(() => businesses.id),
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

export const users = mysqlTable(
  'users',
  {
    id: id(),
    businessId: char('business_id', { length: 36 }).notNull().references(() => businesses.id),
    branchId: char('branch_id', { length: 36 }).references(() => branches.id),
    email: varchar('email', { length: 254 }).notNull(),
    passwordHash: varchar('password_hash', { length: 255 }).notNull(),
    fullName: varchar('full_name', { length: 120 }).notNull(),
    phone: varchar('phone', { length: 30 }),
    role: mysqlEnum('role', ['SUPER_ADMIN', 'OWNER', 'MANAGER', 'RECEPTIONIST', 'STAFF', 'CUSTOMER']).notNull(),
    isActive: boolean('is_active').notNull().default(true),
    lastLoginAt: datetime('last_login_at', { mode: 'date', fsp: 3 }),
    /** Access tokens issued before this instant are rejected (password change, logout-all). */
    sessionInvalidBefore: datetime('session_invalid_before', { mode: 'date', fsp: 3 }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [uniqueIndex('users_email_uq').on(t.email), index('users_role_idx').on(t.role)],
);

export const refreshTokens = mysqlTable(
  'refresh_tokens',
  {
    id: id(),
    userId: char('user_id', { length: 36 }).notNull().references(() => users.id, { onDelete: 'cascade' }),
    familyId: char('family_id', { length: 36 }).notNull(),
    tokenHash: char('token_hash', { length: 64 }).notNull(),
    replacedByTokenId: char('replaced_by_token_id', { length: 36 }),
    expiresAt: datetime('expires_at', { mode: 'date', fsp: 3 }).notNull(),
    revokedAt: datetime('revoked_at', { mode: 'date', fsp: 3 }),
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

export const customerProfiles = mysqlTable('customer_profiles', {
  id: id(),
  userId: char('user_id', { length: 36 }).notNull().references(() => users.id, { onDelete: 'cascade' }),
  dateOfBirth: date('date_of_birth', { mode: 'string' }),
  marketingOptIn: boolean('marketing_opt_in').notNull().default(false),
  notes: text('notes'),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [uniqueIndex('customer_profiles_user_uq').on(t.userId)]);

export const customerAddresses = mysqlTable(
  'customer_addresses',
  {
    id: id(),
    customerId: char('customer_id', { length: 36 }).notNull().references(() => users.id, { onDelete: 'cascade' }),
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

export const staffProfiles = mysqlTable('staff_profiles', {
  id: id(),
  userId: char('user_id', { length: 36 }).notNull().references(() => users.id, { onDelete: 'cascade' }),
  businessId: char('business_id', { length: 36 }).notNull().references(() => businesses.id),
  branchId: char('branch_id', { length: 36 }).notNull().references(() => branches.id),
  displayName: varchar('display_name', { length: 120 }).notNull(),
  title: varchar('title', { length: 100 }).notNull(),
  bio: text('bio'),
  specialties: json('specialties').$type<string[]>().notNull().default([]),
  color: varchar('color', { length: 7 }).notNull().default('#294C3D'),
  isBookable: boolean('is_bookable').notNull().default(true),
  isActive: boolean('is_active').notNull().default(true),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [
  uniqueIndex('staff_profiles_user_uq').on(t.userId),
  index('staff_profiles_branch_idx').on(t.branchId),
]);

export const staffServices = mysqlTable(
  'staff_services',
  {
    staffId: char('staff_id', { length: 36 }).notNull().references(() => staffProfiles.id, { onDelete: 'cascade' }),
    serviceId: char('service_id', { length: 36 }).notNull().references(() => services.id, { onDelete: 'cascade' }),
  },
  (t) => [primaryKey({ columns: [t.staffId, t.serviceId] })],
);

export const staffSchedules = mysqlTable(
  'staff_schedules',
  {
    id: id(),
    staffId: char('staff_id', { length: 36 }).notNull().references(() => staffProfiles.id, { onDelete: 'cascade' }),
    dayOfWeek: int('day_of_week').notNull(),
    startTime: time('start_time').notNull(),
    endTime: time('end_time').notNull(),
    isActive: boolean('is_active').notNull().default(true),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index('staff_schedules_staff_day_idx').on(t.staffId, t.dayOfWeek)],
);

export const staffBreaks = mysqlTable(
  'staff_breaks',
  {
    id: id(),
    staffId: char('staff_id', { length: 36 }).notNull().references(() => staffProfiles.id, { onDelete: 'cascade' }),
    dayOfWeek: int('day_of_week').notNull(),
    startTime: time('start_time').notNull(),
    endTime: time('end_time').notNull(),
    label: varchar('label', { length: 80 }),
    createdAt: createdAt(),
  },
  (t) => [index('staff_breaks_staff_day_idx').on(t.staffId, t.dayOfWeek)],
);

export const staffTimeOff = mysqlTable(
  'staff_time_off',
  {
    id: id(),
    staffId: char('staff_id', { length: 36 }).notNull().references(() => staffProfiles.id, { onDelete: 'cascade' }),
    startAt: datetime('start_at', { mode: 'date', fsp: 3 }).notNull(),
    endAt: datetime('end_at', { mode: 'date', fsp: 3 }).notNull(),
    type: mysqlEnum('type', ['LEAVE', 'BLOCKED', 'TRAINING']).notNull(),
    status: mysqlEnum('status', ['PENDING', 'APPROVED', 'REJECTED']).notNull().default('PENDING'),
    reason: varchar('reason', { length: 500 }).notNull(),
    reviewNote: varchar('review_note', { length: 300 }),
    reviewedBy: char('reviewed_by', { length: 36 }).references(() => users.id),
    reviewedAt: datetime('reviewed_at', { mode: 'date', fsp: 3 }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index('staff_time_off_staff_range_idx').on(t.staffId, t.startAt, t.endAt), index('staff_time_off_status_idx').on(t.status)],
);

export const serviceCategories = mysqlTable(
  'service_categories',
  {
    id: id(),
    businessId: char('business_id', { length: 36 }).notNull().references(() => businesses.id),
    name: varchar('name', { length: 100 }).notNull(),
    slug: varchar('slug', { length: 120 }).notNull(),
    description: varchar('description', { length: 500 }),
    imageUrl: varchar('image_url', { length: 500 }),
    sortOrder: int('sort_order').notNull().default(0),
    isActive: boolean('is_active').notNull().default(true),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [uniqueIndex('service_categories_business_slug_uq').on(t.businessId, t.slug)],
);

export const services = mysqlTable(
  'services',
  {
    id: id(),
    businessId: char('business_id', { length: 36 }).notNull().references(() => businesses.id),
    categoryId: char('category_id', { length: 36 }).notNull().references(() => serviceCategories.id),
    name: varchar('name', { length: 160 }).notNull(),
    slug: varchar('slug', { length: 160 }).notNull(),
    shortDescription: varchar('short_description', { length: 300 }).notNull(),
    description: text('description').notNull(),
    imageUrl: varchar('image_url', { length: 500 }),
    durationMinutes: int('duration_minutes').notNull(),
    bufferMinutes: int('buffer_minutes').notNull().default(15),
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

export const productCategories = mysqlTable(
  'product_categories',
  {
    id: id(),
    businessId: char('business_id', { length: 36 }).notNull().references(() => businesses.id),
    name: varchar('name', { length: 100 }).notNull(),
    slug: varchar('slug', { length: 120 }).notNull(),
    description: varchar('description', { length: 500 }),
    imageUrl: varchar('image_url', { length: 500 }),
    sortOrder: int('sort_order').notNull().default(0),
    isActive: boolean('is_active').notNull().default(true),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [uniqueIndex('product_categories_business_slug_uq').on(t.businessId, t.slug)],
);

export const products = mysqlTable(
  'products',
  {
    id: id(),
    businessId: char('business_id', { length: 36 }).notNull().references(() => businesses.id),
    categoryId: char('category_id', { length: 36 }).notNull().references(() => productCategories.id),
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

export const productVariants = mysqlTable(
  'product_variants',
  {
    id: id(),
    productId: char('product_id', { length: 36 }).notNull().references(() => products.id, { onDelete: 'cascade' }),
    name: varchar('name', { length: 100 }).notNull(),
    sku: varchar('sku', { length: 60 }).notNull(),
    barcode: varchar('barcode', { length: 60 }),
    costPrice: decimal('cost_price', { precision: 12, scale: 2 }).notNull(),
    sellingPrice: decimal('selling_price', { precision: 12, scale: 2 }).notNull(),
    stockQuantity: int('stock_quantity').notNull().default(0),
    reservedQuantity: int('reserved_quantity').notNull().default(0),
    lowStockThreshold: int('low_stock_threshold').notNull().default(5),
    isActive: boolean('is_active').notNull().default(true),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex('product_variants_sku_uq').on(t.sku),
    index('product_variants_product_idx').on(t.productId),
  ],
);

export const suppliers = mysqlTable('suppliers', {
  id: id(),
  businessId: char('business_id', { length: 36 }).notNull().references(() => businesses.id),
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

export const inventoryMovements = mysqlTable(
  'inventory_movements',
  {
    id: id(),
    variantId: char('variant_id', { length: 36 }).notNull().references(() => productVariants.id),
    type: mysqlEnum('type', ['PURCHASE_IN', 'SALE_OUT', 'RETURN_IN', 'ADJUSTMENT', 'RESERVED', 'RELEASED']).notNull(),
    quantity: int('quantity').notNull(),
    reservedDelta: int('reserved_delta').notNull().default(0),
    stockBefore: int('stock_before').notNull(),
    stockAfter: int('stock_after').notNull(),
    reservedBefore: int('reserved_before').notNull(),
    reservedAfter: int('reserved_after').notNull(),
    referenceType: varchar('reference_type', { length: 40 }),
    referenceId: char('reference_id', { length: 36 }),
    note: varchar('note', { length: 400 }),
    supplierId: char('supplier_id', { length: 36 }).references(() => suppliers.id),
    createdBy: char('created_by', { length: 36 }).references(() => users.id),
    createdAt: createdAt(),
  },
  (t) => [
    index('inventory_movements_variant_idx').on(t.variantId, t.createdAt),
    index('inventory_movements_reference_idx').on(t.referenceType, t.referenceId),
  ],
);

export const coupons = mysqlTable(
  'coupons',
  {
    id: id(),
    businessId: char('business_id', { length: 36 }).notNull().references(() => businesses.id),
    code: varchar('code', { length: 40 }).notNull(),
    name: varchar('name', { length: 140 }).notNull(),
    description: varchar('description', { length: 500 }),
    type: mysqlEnum('type', ['PERCENTAGE', 'FIXED_AMOUNT']).notNull(),
    value: decimal('value', { precision: 12, scale: 2 }).notNull(),
    minSpend: decimal('min_spend', { precision: 12, scale: 2 }).notNull().default('0.00'),
    maxDiscount: decimal('max_discount', { precision: 12, scale: 2 }),
    scope: mysqlEnum('scope', ['ALL', 'PRODUCT', 'SERVICE']).notNull().default('ALL'),
    targetId: char('target_id', { length: 36 }),
    startsAt: datetime('starts_at', { mode: 'date', fsp: 3 }).notNull(),
    endsAt: datetime('ends_at', { mode: 'date', fsp: 3 }).notNull(),
    usageLimit: int('usage_limit'),
    perCustomerLimit: int('per_customer_limit'),
    membershipOnly: boolean('membership_only').notNull().default(false),
    isActive: boolean('is_active').notNull().default(true),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [uniqueIndex('coupons_code_uq').on(t.code), index('coupons_active_range_idx').on(t.isActive, t.startsAt, t.endsAt)],
);

export const orders = mysqlTable(
  'orders',
  {
    id: id(),
    businessId: char('business_id', { length: 36 }).notNull().references(() => businesses.id),
    branchId: char('branch_id', { length: 36 }).notNull().references(() => branches.id),
    orderNumber: varchar('order_number', { length: 40 }).notNull(),
    customerId: char('customer_id', { length: 36 }).notNull().references(() => users.id),
    status: mysqlEnum('status', [
      'PENDING_PAYMENT',
      'PAID',
      'PROCESSING',
      'READY_FOR_PICKUP',
      'SHIPPED',
      'COMPLETED',
      'CANCELLED',
      'REFUNDED',
    ])
      .notNull()
      .default('PENDING_PAYMENT'),
    fulfillmentType: mysqlEnum('fulfillment_type', ['DELIVERY', 'PICKUP']).notNull(),
    subtotal: decimal('subtotal', { precision: 12, scale: 2 }).notNull(),
    discountTotal: decimal('discount_total', { precision: 12, scale: 2 }).notNull().default('0.00'),
    shippingTotal: decimal('shipping_total', { precision: 12, scale: 2 }).notNull().default('0.00'),
    total: decimal('total', { precision: 12, scale: 2 }).notNull(),
    couponId: char('coupon_id', { length: 36 }).references(() => coupons.id),
    couponCode: varchar('coupon_code', { length: 40 }),
    shippingAddress: json('shipping_address').$type<Record<string, string>>(),
    customerNote: varchar('customer_note', { length: 500 }),
    idempotencyKey: varchar('idempotency_key', { length: 100 }),
    placedAt: datetime('placed_at', { mode: 'date', fsp: 3 }).notNull().default(sql`CURRENT_TIMESTAMP(3)`),
    paidAt: datetime('paid_at', { mode: 'date', fsp: 3 }),
    completedAt: datetime('completed_at', { mode: 'date', fsp: 3 }),
    cancelledAt: datetime('cancelled_at', { mode: 'date', fsp: 3 }),
    cancelReason: varchar('cancel_reason', { length: 500 }),
    pointsAwardedAt: datetime('points_awarded_at', { mode: 'date', fsp: 3 }),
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

export const orderItems = mysqlTable(
  'order_items',
  {
    id: id(),
    orderId: char('order_id', { length: 36 }).notNull().references(() => orders.id, { onDelete: 'cascade' }),
    productId: char('product_id', { length: 36 }).notNull(),
    variantId: char('variant_id', { length: 36 }).notNull(),
    productName: varchar('product_name', { length: 180 }).notNull(),
    variantName: varchar('variant_name', { length: 100 }).notNull(),
    sku: varchar('sku', { length: 60 }).notNull(),
    imageUrl: varchar('image_url', { length: 500 }),
    unitPrice: decimal('unit_price', { precision: 12, scale: 2 }).notNull(),
    quantity: int('quantity').notNull(),
    lineTotal: decimal('line_total', { precision: 12, scale: 2 }).notNull(),
  },
  (t) => [index('order_items_order_idx').on(t.orderId), index('order_items_variant_idx').on(t.variantId)],
);

export const orderStatusHistory = mysqlTable(
  'order_status_history',
  {
    id: id(),
    orderId: char('order_id', { length: 36 }).notNull().references(() => orders.id, { onDelete: 'cascade' }),
    fromStatus: varchar('from_status', { length: 30 }),
    toStatus: varchar('to_status', { length: 30 }).notNull(),
    note: varchar('note', { length: 500 }),
    changedBy: char('changed_by', { length: 36 }).references(() => users.id),
    createdAt: createdAt(),
  },
  (t) => [index('order_status_history_order_idx').on(t.orderId)],
);

export const couponRedemptions = mysqlTable(
  'coupon_redemptions',
  {
    id: id(),
    couponId: char('coupon_id', { length: 36 }).notNull().references(() => coupons.id),
    customerId: char('customer_id', { length: 36 }).notNull().references(() => users.id),
    orderId: char('order_id', { length: 36 }).references(() => orders.id, { onDelete: 'cascade' }),
    appointmentId: char('appointment_id', { length: 36 }),
    discountAmount: decimal('discount_amount', { precision: 12, scale: 2 }).notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    index('coupon_redemptions_coupon_customer_idx').on(t.couponId, t.customerId),
    index('coupon_redemptions_order_idx').on(t.orderId),
    index('coupon_redemptions_appointment_idx').on(t.appointmentId),
  ],
);

export const appointmentStatusHistory = mysqlTable(
  'appointment_status_history',
  {
    id: id(),
    appointmentId: char('appointment_id', { length: 36 }).notNull(),
    fromStatus: varchar('from_status', { length: 30 }),
    toStatus: varchar('to_status', { length: 30 }).notNull(),
    note: varchar('note', { length: 500 }),
    changedBy: char('changed_by', { length: 36 }).references(() => users.id),
    createdAt: createdAt(),
  },
  (t) => [index('appointment_status_history_appt_idx').on(t.appointmentId)],
);

export const appointments = mysqlTable(
  'appointments',
  {
    id: id(),
    businessId: char('business_id', { length: 36 }).notNull().references(() => businesses.id),
    branchId: char('branch_id', { length: 36 }).notNull().references(() => branches.id),
    appointmentNumber: varchar('appointment_number', { length: 40 }).notNull(),
    customerId: char('customer_id', { length: 36 }).notNull().references(() => users.id),
    staffId: char('staff_id', { length: 36 }).notNull().references(() => staffProfiles.id),
    serviceId: char('service_id', { length: 36 }).notNull().references(() => services.id),
    serviceName: varchar('service_name', { length: 160 }).notNull(),
    durationMinutes: int('duration_minutes').notNull(),
    bufferMinutes: int('buffer_minutes').notNull(),
    startAt: datetime('start_at', { mode: 'date', fsp: 3 }).notNull(),
    endAt: datetime('end_at', { mode: 'date', fsp: 3 }).notNull(),
    bufferEndAt: datetime('buffer_end_at', { mode: 'date', fsp: 3 }).notNull(),
    status: mysqlEnum('status', [
      'PENDING_PAYMENT',
      'PENDING_CONFIRMATION',
      'CONFIRMED',
      'CHECKED_IN',
      'IN_SERVICE',
      'COMPLETED',
      'CANCELLED',
      'NO_SHOW',
      'EXPIRED',
    ])
      .notNull()
      .default('PENDING_PAYMENT'),
    price: decimal('price', { precision: 12, scale: 2 }).notNull(),
    discountAmount: decimal('discount_amount', { precision: 12, scale: 2 }).notNull().default('0.00'),
    totalAmount: decimal('total_amount', { precision: 12, scale: 2 }).notNull(),
    depositAmount: decimal('deposit_amount', { precision: 12, scale: 2 }).notNull().default('0.00'),
    paidAmount: decimal('paid_amount', { precision: 12, scale: 2 }).notNull().default('0.00'),
    couponId: char('coupon_id', { length: 36 }).references(() => coupons.id),
    couponCode: varchar('coupon_code', { length: 40 }),
    customerNotes: varchar('customer_notes', { length: 500 }),
    internalNotes: varchar('internal_notes', { length: 500 }),
    holdId: char('hold_id', { length: 36 }),
    idempotencyKey: varchar('idempotency_key', { length: 100 }),
    paymentDueAt: datetime('payment_due_at', { mode: 'date', fsp: 3 }),
    reminderSentAt: datetime('reminder_sent_at', { mode: 'date', fsp: 3 }),
    checkedInAt: datetime('checked_in_at', { mode: 'date', fsp: 3 }),
    startedAt: datetime('started_at', { mode: 'date', fsp: 3 }),
    completedAt: datetime('completed_at', { mode: 'date', fsp: 3 }),
    cancelledAt: datetime('cancelled_at', { mode: 'date', fsp: 3 }),
    cancelReason: varchar('cancel_reason', { length: 500 }),
    rescheduledFromId: char('rescheduled_from_id', { length: 36 }),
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

export const appointmentItems = mysqlTable(
  'appointment_items',
  {
    id: id(),
    appointmentId: char('appointment_id', { length: 36 }).notNull().references(() => appointments.id, { onDelete: 'cascade' }),
    itemType: mysqlEnum('item_type', ['SERVICE']).notNull().default('SERVICE'),
    serviceId: char('service_id', { length: 36 }).notNull(),
    name: varchar('name', { length: 180 }).notNull(),
    durationMinutes: int('duration_minutes').notNull(),
    unitPrice: decimal('unit_price', { precision: 12, scale: 2 }).notNull(),
    quantity: int('quantity').notNull().default(1),
    lineTotal: decimal('line_total', { precision: 12, scale: 2 }).notNull(),
  },
  (t) => [index('appointment_items_appointment_idx').on(t.appointmentId)],
);

export const bookingHolds = mysqlTable(
  'booking_holds',
  {
    id: id(),
    businessId: char('business_id', { length: 36 }).notNull().references(() => businesses.id),
    branchId: char('branch_id', { length: 36 }).notNull().references(() => branches.id),
    customerId: char('customer_id', { length: 36 }).notNull().references(() => users.id),
    staffId: char('staff_id', { length: 36 }).notNull().references(() => staffProfiles.id),
    serviceId: char('service_id', { length: 36 }).notNull().references(() => services.id),
    startAt: datetime('start_at', { mode: 'date', fsp: 3 }).notNull(),
    endAt: datetime('end_at', { mode: 'date', fsp: 3 }).notNull(),
    bufferEndAt: datetime('buffer_end_at', { mode: 'date', fsp: 3 }).notNull(),
    expiresAt: datetime('expires_at', { mode: 'date', fsp: 3 }).notNull(),
    status: mysqlEnum('status', ['ACTIVE', 'CONSUMED', 'EXPIRED', 'RELEASED']).notNull().default('ACTIVE'),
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

export const payments = mysqlTable(
  'payments',
  {
    id: id(),
    businessId: char('business_id', { length: 36 }).notNull().references(() => businesses.id),
    branchId: char('branch_id', { length: 36 }).notNull().references(() => branches.id),
    paymentNumber: varchar('payment_number', { length: 40 }).notNull(),
    customerId: char('customer_id', { length: 36 }).notNull().references(() => users.id),
    orderId: char('order_id', { length: 36 }).references(() => orders.id),
    appointmentId: char('appointment_id', { length: 36 }).references(() => appointments.id),
    purpose: mysqlEnum('purpose', ['ORDER', 'DEPOSIT', 'BALANCE']).notNull(),
    method: mysqlEnum('method', ['PROMPTPAY_QR', 'BANK_TRANSFER', 'SANDBOX_CARD']).notNull(),
    provider: varchar('provider', { length: 40 }).notNull().default('sandbox'),
    status: mysqlEnum('status', ['PENDING', 'SUBMITTED', 'APPROVED', 'REJECTED', 'REFUNDED', 'PARTIALLY_REFUNDED'])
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
    customerNote: varchar('customer_note', { length: 300 }),
    submittedAt: datetime('submitted_at', { mode: 'date', fsp: 3 }),
    reviewedBy: char('reviewed_by', { length: 36 }).references(() => users.id),
    reviewedAt: datetime('reviewed_at', { mode: 'date', fsp: 3 }),
    rejectionReason: varchar('rejection_reason', { length: 500 }),
    paidAt: datetime('paid_at', { mode: 'date', fsp: 3 }),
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

export const paymentAuditLogs = mysqlTable(
  'payment_audit_logs',
  {
    id: id(),
    paymentId: char('payment_id', { length: 36 }).notNull().references(() => payments.id, { onDelete: 'cascade' }),
    action: varchar('action', { length: 60 }).notNull(),
    fromStatus: varchar('from_status', { length: 30 }),
    toStatus: varchar('to_status', { length: 30 }),
    actorId: char('actor_id', { length: 36 }).references(() => users.id),
    metadata: json('metadata').$type<Record<string, unknown>>(),
    createdAt: createdAt(),
  },
  (t) => [index('payment_audit_logs_payment_idx').on(t.paymentId, t.createdAt)],
);

export const refunds = mysqlTable(
  'refunds',
  {
    id: id(),
    paymentId: char('payment_id', { length: 36 }).notNull().references(() => payments.id),
    orderId: char('order_id', { length: 36 }).references(() => orders.id),
    appointmentId: char('appointment_id', { length: 36 }).references(() => appointments.id),
    amount: decimal('amount', { precision: 12, scale: 2 }).notNull(),
    reason: varchar('reason', { length: 500 }).notNull(),
    status: mysqlEnum('status', ['COMPLETED', 'REJECTED']).notNull().default('COMPLETED'),
    requestedBy: char('requested_by', { length: 36 }).references(() => users.id),
    processedBy: char('processed_by', { length: 36 }).references(() => users.id),
    createdAt: createdAt(),
    processedAt: datetime('processed_at', { mode: 'date', fsp: 3 }),
  },
  (t) => [index('refunds_payment_idx').on(t.paymentId), index('refunds_order_idx').on(t.orderId)],
);

export const memberships = mysqlTable('memberships', {
  id: id(),
  customerId: char('customer_id', { length: 36 }).notNull().references(() => users.id, { onDelete: 'cascade' }),
  tier: mysqlEnum('tier', ['MEMBER', 'SILVER', 'GOLD']).notNull().default('MEMBER'),
  pointsBalance: int('points_balance').notNull().default(0),
  lifetimePoints: int('lifetime_points').notNull().default(0),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [uniqueIndex('memberships_customer_uq').on(t.customerId)]);

export const rewards = mysqlTable('rewards', {
  id: id(),
  businessId: char('business_id', { length: 36 }).notNull().references(() => businesses.id),
  name: varchar('name', { length: 140 }).notNull(),
  description: varchar('description', { length: 500 }).notNull(),
  pointsCost: int('points_cost').notNull(),
  value: decimal('value', { precision: 12, scale: 2 }).notNull(),
  minSpend: decimal('min_spend', { precision: 12, scale: 2 }).notNull().default('0.00'),
  validityDays: int('validity_days').notNull().default(30),
  isActive: boolean('is_active').notNull().default(true),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const rewardRedemptions = mysqlTable(
  'reward_redemptions',
  {
    id: id(),
    customerId: char('customer_id', { length: 36 }).notNull().references(() => users.id),
    rewardId: char('reward_id', { length: 36 }).notNull().references(() => rewards.id),
    rewardName: varchar('reward_name', { length: 140 }).notNull(),
    pointsSpent: int('points_spent').notNull(),
    couponId: char('coupon_id', { length: 36 }).notNull().references(() => coupons.id),
    status: mysqlEnum('status', ['ACTIVE', 'USED', 'EXPIRED']).notNull().default('ACTIVE'),
    redeemedAt: datetime('redeemed_at', { mode: 'date', fsp: 3 }).notNull().default(sql`CURRENT_TIMESTAMP(3)`),
    expiresAt: datetime('expires_at', { mode: 'date', fsp: 3 }).notNull(),
  },
  (t) => [index('reward_redemptions_customer_idx').on(t.customerId, t.redeemedAt)],
);

export const loyaltyTransactions = mysqlTable(
  'loyalty_transactions',
  {
    id: id(),
    membershipId: char('membership_id', { length: 36 }).notNull().references(() => memberships.id, { onDelete: 'cascade' }),
    customerId: char('customer_id', { length: 36 }).notNull().references(() => users.id, { onDelete: 'cascade' }),
    type: mysqlEnum('type', ['EARN', 'REDEEM', 'ADJUST', 'EXPIRE', 'REVERSAL']).notNull(),
    points: int('points').notNull(),
    orderId: char('order_id', { length: 36 }).references(() => orders.id),
    appointmentId: char('appointment_id', { length: 36 }).references(() => appointments.id),
    description: varchar('description', { length: 300 }).notNull(),
    expiresAt: datetime('expires_at', { mode: 'date', fsp: 3 }),
    expiredAt: datetime('expired_at', { mode: 'date', fsp: 3 }),
    createdBy: char('created_by', { length: 36 }).references(() => users.id),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex('loyalty_order_type_uq').on(t.orderId, t.type),
    uniqueIndex('loyalty_appointment_type_uq').on(t.appointmentId, t.type),
    index('loyalty_customer_idx').on(t.customerId, t.createdAt),
    index('loyalty_expiry_idx').on(t.type, t.expiresAt, t.expiredAt),
  ],
);

export const notifications = mysqlTable(
  'notifications',
  {
    id: id(),
    userId: char('user_id', { length: 36 }).notNull().references(() => users.id, { onDelete: 'cascade' }),
    type: varchar('type', { length: 60 }).notNull(),
    title: varchar('title', { length: 160 }).notNull(),
    message: varchar('message', { length: 500 }).notNull(),
    link: varchar('link', { length: 255 }),
    isRead: boolean('is_read').notNull().default(false),
    createdAt: createdAt(),
  },
  (t) => [index('notifications_user_idx').on(t.userId, t.isRead, t.createdAt)],
);

export const auditLogs = mysqlTable(
  'audit_logs',
  {
    id: id(),
    businessId: char('business_id', { length: 36 }).notNull().references(() => businesses.id),
    actorId: char('actor_id', { length: 36 }).references(() => users.id),
    actorEmail: varchar('actor_email', { length: 254 }),
    action: varchar('action', { length: 80 }).notNull(),
    entityType: varchar('entity_type', { length: 60 }).notNull(),
    entityId: char('entity_id', { length: 36 }),
    summary: varchar('summary', { length: 400 }),
    before: json('before').$type<Record<string, unknown>>(),
    after: json('after').$type<Record<string, unknown>>(),
    ip: varchar('ip', { length: 64 }),
    userAgent: varchar('user_agent', { length: 300 }),
    createdAt: createdAt(),
  },
  (t) => [index('audit_logs_created_idx').on(t.createdAt), index('audit_logs_entity_idx').on(t.entityType, t.entityId)],
);

export const businessSettings = mysqlTable(
  'business_settings',
  {
    id: id(),
    businessId: char('business_id', { length: 36 }).notNull().references(() => businesses.id),
    key: varchar('key', { length: 80 }).notNull(),
    value: json('value').$type<unknown>().notNull(),
    updatedBy: char('updated_by', { length: 36 }).references(() => users.id),
    updatedAt: updatedAt(),
  },
  (t) => [uniqueIndex('business_settings_business_key_uq').on(t.businessId, t.key)],
);

export const testimonials = mysqlTable('testimonials', {
  id: id(),
  businessId: char('business_id', { length: 36 }).notNull().references(() => businesses.id),
  customerName: varchar('customer_name', { length: 100 }).notNull(),
  caption: varchar('caption', { length: 140 }),
  quote: varchar('quote', { length: 700 }).notNull(),
  rating: int('rating').notNull().default(5),
  isFeatured: boolean('is_featured').notNull().default(true),
  isActive: boolean('is_active').notNull().default(true),
  sortOrder: int('sort_order').notNull().default(0),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const contactMessages = mysqlTable(
  'contact_messages',
  {
    id: id(),
    businessId: char('business_id', { length: 36 }).notNull().references(() => businesses.id),
    name: varchar('name', { length: 120 }).notNull(),
    email: varchar('email', { length: 254 }).notNull(),
    phone: varchar('phone', { length: 30 }),
    subject: varchar('subject', { length: 160 }).notNull(),
    message: text('message').notNull(),
    status: mysqlEnum('status', ['NEW', 'READ', 'ARCHIVED']).notNull().default('NEW'),
    createdAt: createdAt(),
  },
  (t) => [index('contact_messages_status_idx').on(t.status, t.createdAt)],
);
