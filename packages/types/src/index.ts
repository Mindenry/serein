import type {
  AppointmentStatus,
  CouponScope,
  CouponType,
  FulfillmentType,
  InventoryMovementType,
  LoyaltyTier,
  OrderStatus,
  PaymentMethod,
  PaymentPurpose,
  PaymentStatus,
  TimeOffStatus,
  TimeOffType,
  UserRole,
} from '@serein/shared';

export interface AuthUser {
  id: string;
  email: string;
  fullName: string;
  phone: string | null;
  role: UserRole;
  businessId: string;
  branchId: string | null;
  staffProfileId?: string | null;
  loyaltyTier?: LoyaltyTier | null;
  /** False until the account confirms its email address. Existing seeded accounts are verified. */
  emailVerified?: boolean;
}

export interface AuthVerificationInfo {
  sent: boolean;
  /** Present only when no email provider is configured (demo mode): the link an email would have carried. */
  demoUrl?: string | null;
}

export interface AuthResponse {
  user: AuthUser;
  accessTokenExpiresAt: string;
}

export interface RegisterResponse extends AuthResponse {
  verification?: AuthVerificationInfo;
}

export interface PasswordResetRequestResponse {
  ok: boolean;
  demoUrl?: string;
}

export interface ApiErrorShape {
  statusCode: number;
  code: string;
  message: string;
  details?: Array<{ path: string; message: string }>;
  timestamp: string;
  path: string;
}

export interface Paginated<T> {
  items: T[];
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export interface Category {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  imageUrl: string | null;
  sortOrder: number;
  isActive: boolean;
  productCount?: number;
  serviceCount?: number;
}

export interface ProductVariant {
  id: string;
  productId: string;
  name: string;
  sku: string;
  barcode: string | null;
  costPrice?: string;
  sellingPrice: string;
  stockQuantity: number;
  reservedQuantity: number;
  availableQuantity: number;
  lowStockThreshold: number;
  isActive: boolean;
}

export interface ProductSummary {
  id: string;
  categoryId: string;
  categoryName?: string;
  categorySlug?: string;
  name: string;
  slug: string;
  shortDescription: string;
  imageUrl: string | null;
  isFeatured: boolean;
  isActive: boolean;
  fromPrice: string;
  fromPriceMinor: number;
  compareAtPrice?: string | null;
  inStock: boolean;
  variants?: ProductVariant[];
  createdAt?: string;
}

export interface ProductDetail extends ProductSummary {
  description: string;
  ingredients: string | null;
  howToUse: string | null;
  variants: ProductVariant[];
  related?: ProductSummary[];
}

export interface ServiceSummary {
  id: string;
  categoryId: string;
  categoryName?: string;
  categorySlug?: string;
  name: string;
  slug: string;
  shortDescription: string;
  imageUrl: string | null;
  durationMinutes: number;
  bufferMinutes: number;
  price: string;
  priceMinor: number;
  depositAmount: string;
  depositMinor: number;
  isActive: boolean;
  isFeatured: boolean;
  staff?: Array<{ id: string; displayName: string; title: string; color: string }>;
}

export interface ServiceDetail extends ServiceSummary {
  description: string;
}

export interface Testimonial {
  id: string;
  customerName: string;
  caption: string | null;
  quote: string;
  rating: number;
}

export interface BusinessInfo {
  name: string;
  legalName: string | null;
  timezone: string;
  currency: string;
  email: string;
  phone: string;
  address: string;
  branch: {
    id: string;
    name: string;
    code: string;
    address: string;
    phone: string;
    email: string;
    timezone: string;
  };
}

export interface QuoteLine {
  variantId: string;
  productId: string;
  productName: string;
  variantName: string;
  sku: string;
  imageUrl: string | null;
  unitPriceMinor: number;
  quantity: number;
  lineTotalMinor: number;
  availableQuantity: number;
  inStock: boolean;
}

export interface QuoteResult {
  lines: QuoteLine[];
  itemCount: number;
  subtotalMinor: number;
  discountMinor: number;
  shippingMinor: number;
  totalMinor: number;
  coupon: {
    code: string;
    name: string;
    discountMinor: number;
    message: string;
  } | null;
  couponError?: string | null;
  fulfillmentType: FulfillmentType;
  freeShippingThresholdMinor: number;
}

export interface Address {
  id: string;
  label: string;
  recipientName: string;
  phone: string;
  line1: string;
  line2: string | null;
  subdistrict: string;
  district: string;
  province: string;
  postalCode: string;
  isDefault: boolean;
}

export interface OrderStatusHistoryEntry {
  id: string;
  fromStatus: OrderStatus | null;
  toStatus: OrderStatus;
  note: string | null;
  changedBy: string | null;
  createdAt: string;
}

export interface PaymentSummary {
  id: string;
  paymentNumber: string;
  purpose: PaymentPurpose;
  method: PaymentMethod;
  provider: string;
  status: PaymentStatus;
  amount: string;
  amountMinor: number;
  currency: string;
  reference: string;
  transferReference: string | null;
  qrPayload: string | null;
  qrDataUrl?: string | null;
  slipUrl: string | null;
  slipOriginalName: string | null;
  submittedAt: string | null;
  reviewedAt: string | null;
  rejectionReason: string | null;
  paidAt: string | null;
  createdAt: string;
  orderId?: string | null;
  appointmentId?: string | null;
  orderNumber?: string | null;
  appointmentNumber?: string | null;
  customerName?: string;
  customerEmail?: string;
  refundedAmountMinor?: number;
  sandbox?: boolean;
}

export interface OrderItem {
  id: string;
  productId: string;
  variantId: string;
  productName: string;
  variantName: string;
  sku: string;
  imageUrl: string | null;
  unitPrice: string;
  quantity: number;
  lineTotal: string;
}

export interface OrderSummary {
  id: string;
  orderNumber: string;
  status: OrderStatus;
  fulfillmentType: FulfillmentType;
  subtotal: string;
  discountTotal: string;
  shippingTotal: string;
  total: string;
  totalMinor: number;
  couponCode: string | null;
  itemCount: number;
  createdAt: string;
  paidAt: string | null;
  completedAt: string | null;
  customerName?: string;
  customerEmail?: string;
}

export interface OrderDetail extends OrderSummary {
  items: OrderItem[];
  shippingAddress: Record<string, string> | null;
  customerNote: string | null;
  cancelReason: string | null;
  payments: PaymentSummary[];
  history: OrderStatusHistoryEntry[];
  canCancel?: boolean;
}

export interface StaffSummary {
  id: string;
  userId: string;
  displayName: string;
  title: string;
  bio: string | null;
  specialties: string[];
  color: string;
  isBookable: boolean;
  isActive: boolean;
  email?: string;
  phone?: string | null;
  serviceIds?: string[];
}

export interface AvailabilitySlot {
  startAt: string;
  endAt: string;
  localStart: string;
  localEnd: string;
  staffId: string;
  staffName: string;
  staffTitle: string;
  staffColor: string;
}

export interface AvailabilityResponse {
  date: string;
  serviceId: string;
  durationMinutes: number;
  bufferMinutes: number;
  timezone: string;
  slots: AvailabilitySlot[];
}

export interface BookingQuote {
  serviceId: string;
  serviceName: string;
  priceMinor: number;
  discountMinor: number;
  totalMinor: number;
  depositMinor: number;
  payableNowMinor: number;
  coupon: { code: string; name: string; discountMinor: number } | null;
  couponError?: string | null;
}

export interface HoldResult {
  id: string;
  serviceId: string;
  staffId: string;
  staffName: string;
  startAt: string;
  endAt: string;
  expiresAt: string;
  status: 'ACTIVE';
}

export interface AppointmentSummary {
  id: string;
  appointmentNumber: string;
  status: AppointmentStatus;
  startAt: string;
  endAt: string;
  price: string;
  discountAmount: string;
  totalAmount: string;
  depositAmount: string;
  paidAmount: string;
  serviceId: string;
  serviceName: string;
  serviceImageUrl: string | null;
  durationMinutes: number;
  staffId: string;
  staffName: string;
  staffColor: string;
  customerId: string;
  customerName?: string;
  customerEmail?: string;
  customerPhone?: string | null;
  couponCode: string | null;
  paymentDueAt: string | null;
  createdAt: string;
}

export interface AppointmentDetail extends AppointmentSummary {
  customerNotes: string | null;
  internalNotes: string | null;
  checkedInAt: string | null;
  startedAt: string | null;
  completedAt: string | null;
  cancelledAt: string | null;
  cancelReason: string | null;
  payments: PaymentSummary[];
  history: Array<{
    id: string;
    fromStatus: AppointmentStatus | null;
    toStatus: AppointmentStatus;
    note: string | null;
    createdAt: string;
  }>;
  allowedTransitions: AppointmentStatus[];
  canReschedule: boolean;
  canCancel: boolean;
}

export interface MembershipSummary {
  id: string;
  tier: LoyaltyTier;
  pointsBalance: number;
  lifetimePoints: number;
  nextTier: { tier: LoyaltyTier; pointsNeeded: number } | null;
  earnRateThbPerPoint: number;
  expiryDays: number;
  transactions: Array<{
    id: string;
    type: string;
    points: number;
    description: string;
    createdAt: string;
    expiresAt: string | null;
  }>;
}

export interface Reward {
  id: string;
  name: string;
  description: string;
  pointsCost: number;
  value: string;
  minSpend: string;
  validityDays: number;
  isActive: boolean;
  canRedeem?: boolean;
}

export interface RewardRedemption {
  id: string;
  rewardName: string;
  pointsSpent: number;
  status: string;
  redeemedAt: string;
  expiresAt: string;
  couponCode: string;
}

export interface NotificationItem {
  id: string;
  type: string;
  title: string;
  message: string;
  link: string | null;
  isRead: boolean;
  createdAt: string;
}

export interface CouponPublic {
  id: string;
  code: string;
  name: string;
  description: string | null;
  type: CouponType;
  value: string;
  minSpend: string;
  maxDiscount: string | null;
  scope: CouponScope;
  endsAt: string;
  membershipOnly: boolean;
}

export interface StaffTimeOff {
  id: string;
  staffId: string;
  staffName?: string;
  startAt: string;
  endAt: string;
  type: TimeOffType;
  status: TimeOffStatus;
  reason: string;
  reviewNote?: string | null;
  createdAt: string;
}

export interface StaffSchedule {
  id: string;
  staffId: string;
  dayOfWeek: number;
  startTime: string;
  endTime: string;
  isActive: boolean;
}

export interface StaffBreak {
  id: string;
  staffId: string;
  dayOfWeek: number;
  startTime: string;
  endTime: string;
  label: string | null;
}

export interface InventoryVariantRow extends ProductVariant {
  costPrice: string;
  variantName: string;
  productName: string;
  productSlug: string;
  imageUrl: string | null;
  categoryName: string;
  stockValueMinor: number;
  isLowStock: boolean;
}

export interface InventoryMovement {
  id: string;
  variantId: string;
  productName: string;
  variantName: string;
  sku: string;
  type: InventoryMovementType;
  quantity: number;
  reservedDelta: number;
  stockBefore: number;
  stockAfter: number;
  reservedBefore: number;
  reservedAfter: number;
  referenceType: string | null;
  referenceId: string | null;
  note: string | null;
  createdByName: string | null;
  createdAt: string;
}

export interface Supplier {
  id: string;
  name: string;
  contactName: string | null;
  email: string | null;
  phone: string | null;
  address: string | null;
  notes: string | null;
  isActive: boolean;
}

export interface AuditLogEntry {
  id: string;
  actorId: string | null;
  actorName: string | null;
  actorEmail: string | null;
  action: string;
  entityType: string;
  entityId: string | null;
  summary: string | null;
  ip: string | null;
  createdAt: string;
}

export interface DashboardOverview {
  range: { from: string; to: string };
  revenue: {
    todayMinor: number;
    monthMinor: number;
    rangeMinor: number;
    orderRevenueMinor: number;
    serviceRevenueMinor: number;
    refundsMinor: number;
    pendingPaymentsMinor: number;
    pendingPaymentsCount: number;
  };
  appointments: {
    today: number;
    upcoming: number;
    completedRange: number;
    cancellationRate: number;
    noShowRate: number;
    pendingPayment: number;
  };
  orders: {
    pendingPayment: number;
    toProcess: number;
    today: number;
    range: number;
  };
  lowStock: Array<{ variantId: string; productName: string; variantName: string; sku: string; available: number; threshold: number }>;
  topProducts: Array<{ productName: string; quantity: number; revenueMinor: number }>;
  popularServices: Array<{ serviceName: string; bookings: number; revenueMinor: number }>;
  revenueTrend: Array<{ date: string; orderMinor: number; serviceMinor: number; totalMinor: number }>;
  recentAppointments: AppointmentSummary[];
  pendingPayments: PaymentSummary[];
}

export interface ReportResult {
  from: string;
  to: string;
  definition: string;
  cards: Array<{ label: string; value: string; hint?: string }>;
  tables: Array<{ title: string; columns: Array<{ key: string; label: string; align?: 'left' | 'right' }>; rows: Array<Record<string, string | number>> }>;
}

// ── Reviews ────────────────────────────────────────────────────────────────
export type ReviewTargetType = 'PRODUCT' | 'SERVICE';
export type ReviewStatus = 'PENDING' | 'APPROVED' | 'REJECTED';

export interface ReviewPublic {
  id: string;
  rating: number;
  comment: string;
  customerName: string;
  createdAt: string;
}

export interface ReviewSummary {
  average: number;
  count: number;
  /** Index 0 = 1 star … index 4 = 5 stars. */
  distribution: [number, number, number, number, number];
}

export interface ReviewListResponse {
  summary: ReviewSummary;
  items: ReviewPublic[];
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export interface MyReview {
  id: string;
  targetType: ReviewTargetType;
  targetId: string;
  targetName: string;
  rating: number;
  comment: string;
  status: ReviewStatus;
  createdAt: string;
  updatedAt: string;
}

export interface AdminReview {
  id: string;
  targetType: ReviewTargetType;
  targetId: string;
  targetName: string;
  rating: number;
  comment: string;
  status: ReviewStatus;
  customerName: string;
  createdAt: string;
  updatedAt: string;
  moderatedAt: string | null;
}

export interface ReviewActionResponse {
  review: MyReview;
}

export interface AdminReviewActionResponse {
  review: AdminReview;
}

export interface AdminReviewListResponse {
  items: AdminReview[];
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export interface MyReviewListResponse {
  items: MyReview[];
}
