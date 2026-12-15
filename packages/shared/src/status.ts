export const ORDER_STATUSES = [
  'PENDING_PAYMENT',
  'PAID',
  'PROCESSING',
  'READY_FOR_PICKUP',
  'SHIPPED',
  'COMPLETED',
  'CANCELLED',
  'REFUNDED',
] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

export const APPOINTMENT_STATUSES = [
  'PENDING_PAYMENT',
  'PENDING_CONFIRMATION',
  'CONFIRMED',
  'CHECKED_IN',
  'IN_SERVICE',
  'COMPLETED',
  'CANCELLED',
  'NO_SHOW',
  'EXPIRED',
] as const;
export type AppointmentStatus = (typeof APPOINTMENT_STATUSES)[number];

export const PAYMENT_STATUSES = [
  'PENDING',
  'SUBMITTED',
  'APPROVED',
  'REJECTED',
  'REFUNDED',
  'PARTIALLY_REFUNDED',
] as const;
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

export const PAYMENT_METHODS = ['PROMPTPAY_QR', 'BANK_TRANSFER', 'SANDBOX_CARD'] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

export const PAYMENT_PURPOSES = ['ORDER', 'DEPOSIT', 'BALANCE'] as const;
export type PaymentPurpose = (typeof PAYMENT_PURPOSES)[number];

export const FULFILLMENT_TYPES = ['DELIVERY', 'PICKUP'] as const;
export type FulfillmentType = (typeof FULFILLMENT_TYPES)[number];

export const INVENTORY_MOVEMENT_TYPES = [
  'PURCHASE_IN',
  'SALE_OUT',
  'RETURN_IN',
  'ADJUSTMENT',
  'RESERVED',
  'RELEASED',
] as const;
export type InventoryMovementType = (typeof INVENTORY_MOVEMENT_TYPES)[number];

export const COUPON_TYPES = ['PERCENTAGE', 'FIXED_AMOUNT'] as const;
export const COUPON_SCOPES = ['ALL', 'PRODUCT', 'SERVICE'] as const;
export type CouponType = (typeof COUPON_TYPES)[number];
export type CouponScope = (typeof COUPON_SCOPES)[number];

export const HOLD_STATUSES = ['ACTIVE', 'CONSUMED', 'EXPIRED', 'RELEASED'] as const;
export type HoldStatus = (typeof HOLD_STATUSES)[number];

export const LOYALTY_TIERS = ['MEMBER', 'SILVER', 'GOLD'] as const;
export type LoyaltyTier = (typeof LOYALTY_TIERS)[number];

export const TIME_OFF_TYPES = ['LEAVE', 'BLOCKED', 'TRAINING'] as const;
export type TimeOffType = (typeof TIME_OFF_TYPES)[number];
export const TIME_OFF_STATUSES = ['PENDING', 'APPROVED', 'REJECTED'] as const;
export type TimeOffStatus = (typeof TIME_OFF_STATUSES)[number];
export const REFUND_STATUSES = ['COMPLETED', 'REJECTED'] as const;

/** Statuses in which an appointment occupies a staff member's calendar. */
export const BLOCKING_APPOINTMENT_STATUSES: AppointmentStatus[] = [
  'PENDING_PAYMENT',
  'PENDING_CONFIRMATION',
  'CONFIRMED',
  'CHECKED_IN',
  'IN_SERVICE',
];

/** Legal staff/admin appointment transitions. */
export const APPOINTMENT_TRANSITIONS: Record<AppointmentStatus, AppointmentStatus[]> = {
  PENDING_PAYMENT: ['CONFIRMED', 'CANCELLED', 'EXPIRED'],
  PENDING_CONFIRMATION: ['CONFIRMED', 'CANCELLED'],
  CONFIRMED: ['CHECKED_IN', 'CANCELLED', 'NO_SHOW'],
  CHECKED_IN: ['IN_SERVICE', 'CANCELLED', 'NO_SHOW'],
  IN_SERVICE: ['COMPLETED'],
  COMPLETED: [],
  CANCELLED: [],
  NO_SHOW: [],
  EXPIRED: [],
};

export const ORDER_TRANSITIONS: Record<OrderStatus, OrderStatus[]> = {
  PENDING_PAYMENT: ['PAID', 'CANCELLED'],
  PAID: ['PROCESSING', 'CANCELLED', 'REFUNDED'],
  PROCESSING: ['READY_FOR_PICKUP', 'SHIPPED', 'CANCELLED', 'REFUNDED'],
  READY_FOR_PICKUP: ['COMPLETED', 'REFUNDED'],
  SHIPPED: ['COMPLETED', 'REFUNDED'],
  COMPLETED: ['REFUNDED'],
  CANCELLED: [],
  REFUNDED: [],
};

export const PAYMENT_TRANSITIONS: Record<PaymentStatus, PaymentStatus[]> = {
  PENDING: ['SUBMITTED', 'REJECTED'],
  SUBMITTED: ['APPROVED', 'REJECTED'],
  // A rejected payment may be resubmitted once with a corrected slip/reference.
  REJECTED: ['SUBMITTED'],
  APPROVED: ['REFUNDED', 'PARTIALLY_REFUNDED'],
  REFUNDED: [],
  PARTIALLY_REFUNDED: ['REFUNDED'],
};
