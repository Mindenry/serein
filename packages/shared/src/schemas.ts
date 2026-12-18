import { z } from 'zod';
import { COUPON_SCOPES, COUPON_TYPES, FULFILLMENT_TYPES, PAYMENT_METHODS, TIME_OFF_TYPES } from './status';

const trimmed = (min: number, max: number) => z.string().trim().min(min).max(max);

export const emailSchema = z.string().trim().toLowerCase().email().max(254);
export const passwordSchema = z
  .string()
  .min(10, 'Password must be at least 10 characters')
  .max(128)
  .regex(/[a-z]/, 'Password must include a lowercase letter')
  .regex(/[A-Z]/, 'Password must include an uppercase letter')
  .regex(/[0-9]/, 'Password must include a number');

const phoneSchema = z
  .string()
  .trim()
  .regex(/^[0-9+\-() ]{7,20}$/, 'Enter a valid phone number')
  .optional()
  .or(z.literal(''));

const optionalText = (max: number) => z.string().trim().max(max).optional().or(z.literal(''));
const moneyString = z
  .string()
  .trim()
  .regex(/^\d{1,9}(\.\d{1,2})?$/, 'Enter an amount with up to 2 decimal places');
const isoDate = z.string().datetime({ offset: true });
const dateOnly = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD');
const timeOnly = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/, 'Use HH:mm');
const uuid = z.string().uuid();
const emptyToUndefined = (value: unknown) => (value === '' || value === null ? undefined : value);

export const registerSchema = z.object({
  fullName: trimmed(2, 100),
  email: emailSchema,
  password: passwordSchema,
  phone: phoneSchema,
});
export type RegisterInput = z.infer<typeof registerSchema>;

export const loginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1).max(128),
});
export type LoginInput = z.infer<typeof loginSchema>;

export const forgotPasswordSchema = z.object({ email: emailSchema });
export type ForgotPasswordInput = z.infer<typeof forgotPasswordSchema>;

export const resetPasswordSchema = z.object({
  token: trimmed(20, 256),
  password: passwordSchema,
});
export type ResetPasswordInput = z.infer<typeof resetPasswordSchema>;

export const verifyEmailSchema = z.object({ token: trimmed(20, 256) });
export type VerifyEmailInput = z.infer<typeof verifyEmailSchema>;

export const profileUpdateSchema = z.object({
  fullName: trimmed(2, 100).optional(),
  phone: phoneSchema,
  dateOfBirth: dateOnly.optional().or(z.literal('')),
  marketingOptIn: z.boolean().optional(),
  notes: optionalText(500),
});
export type ProfileUpdateInput = z.infer<typeof profileUpdateSchema>;

export const passwordChangeSchema = z.object({
  currentPassword: z.string().min(1).max(128),
  newPassword: passwordSchema,
});

export const addressSchema = z.object({
  label: trimmed(1, 40).default('Home'),
  recipientName: trimmed(2, 100),
  phone: z.string().trim().regex(/^[0-9+\-() ]{7,20}$/, 'Enter a valid phone number'),
  line1: trimmed(3, 160),
  line2: optionalText(160),
  subdistrict: trimmed(1, 80),
  district: trimmed(1, 80),
  province: trimmed(1, 80),
  postalCode: z.string().trim().regex(/^\d{5}$/, 'Postal code must be 5 digits'),
  isDefault: z.boolean().optional().default(false),
});
export type AddressInput = z.infer<typeof addressSchema>;

// ── Catalog ────────────────────────────────────────────────────────────────
export const PRODUCT_SORTS = ['newest', 'price_asc', 'price_desc', 'name_asc', 'featured'] as const;
export const SERVICE_SORTS = ['featured', 'price_asc', 'price_desc', 'duration_asc', 'name_asc'] as const;

export const productQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(48).default(12),
  search: z.string().trim().max(100).optional(),
  category: z.string().trim().max(120).optional(),
  sort: z.enum(PRODUCT_SORTS).default('featured'),
  featured: z.enum(['true', 'false']).optional(),
  minPrice: z.coerce.number().min(0).max(1000000).optional(),
  maxPrice: z.coerce.number().min(0).max(1000000).optional(),
});
export type ProductQuery = z.infer<typeof productQuerySchema>;

export const serviceQuerySchema = z.object({
  search: z.string().trim().max(100).optional(),
  category: z.string().trim().max(120).optional(),
  featured: z.enum(['true', 'false']).optional(),
  sort: z.enum(SERVICE_SORTS).default('featured'),
  includeInactive: z.enum(['true', 'false']).optional(),
});
export type ServiceQuery = z.infer<typeof serviceQuerySchema>;

export const categorySchema = z.object({
  name: trimmed(2, 80),
  slug: z.string().trim().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).max(90).optional().or(z.literal('')),
  description: optionalText(500),
  imageUrl: optionalText(500),
  sortOrder: z.coerce.number().int().min(0).max(999).optional().default(0),
  isActive: z.boolean().optional().default(true),
});

export const variantSchema = z.object({
  name: trimmed(1, 80),
  sku: z.string().trim().regex(/^[A-Za-z0-9_-]{3,40}$/, 'SKU may contain letters, numbers, - and _'),
  barcode: optionalText(40),
  costPrice: moneyString,
  sellingPrice: moneyString,
  stockQuantity: z.coerce.number().int().min(0).max(1_000_000).optional().default(0),
  lowStockThreshold: z.coerce.number().int().min(0).max(100_000).optional().default(5),
  isActive: z.boolean().optional().default(true),
});
export type VariantInput = z.infer<typeof variantSchema>;

export const productSchema = z.object({
  categoryId: uuid,
  name: trimmed(2, 120),
  slug: z.string().trim().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).max(140).optional().or(z.literal('')),
  shortDescription: trimmed(5, 240),
  description: trimmed(10, 5000),
  imageUrl: optionalText(500),
  ingredients: optionalText(2000),
  howToUse: optionalText(2000),
  isFeatured: z.boolean().optional().default(false),
  isActive: z.boolean().optional().default(true),
  variants: z.array(variantSchema).min(1, 'At least one variant is required').max(20).optional(),
});

export const productUpdateSchema = productSchema.omit({ variants: true }).partial();

export const serviceSchema = z.object({
  categoryId: uuid,
  name: trimmed(2, 120),
  slug: z.string().trim().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).max(140).optional().or(z.literal('')),
  shortDescription: trimmed(5, 240),
  description: trimmed(10, 5000),
  imageUrl: optionalText(500),
  durationMinutes: z.coerce.number().int().min(15).max(480),
  bufferMinutes: z.coerce.number().int().min(0).max(120).optional().default(15),
  price: moneyString,
  depositAmount: moneyString.optional().default('0.00'),
  isActive: z.boolean().optional().default(true),
  isFeatured: z.boolean().optional().default(false),
  staffIds: z.array(uuid).max(100).optional(),
});
export const serviceUpdateSchema = serviceSchema.partial();

// ── Staff ──────────────────────────────────────────────────────────────────
export const staffCreateSchema = z.object({
  email: emailSchema,
  password: passwordSchema,
  fullName: trimmed(2, 100),
  phone: phoneSchema,
  title: trimmed(2, 80),
  bio: optionalText(1000),
  specialties: z.array(trimmed(1, 60)).max(12).optional().default([]),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional().default('#294C3D'),
  isBookable: z.boolean().optional().default(true),
  serviceIds: z.array(uuid).max(100).optional().default([]),
});

export const staffUpdateSchema = z.object({
  fullName: trimmed(2, 100).optional(),
  phone: phoneSchema,
  title: trimmed(2, 80).optional(),
  bio: optionalText(1000),
  specialties: z.array(trimmed(1, 60)).max(12).optional(),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
  isBookable: z.boolean().optional(),
  isActive: z.boolean().optional(),
  serviceIds: z.array(uuid).max(100).optional(),
});

export const scheduleEntrySchema = z.object({
  dayOfWeek: z.coerce.number().int().min(0).max(6),
  startTime: timeOnly,
  endTime: timeOnly,
  isActive: z.boolean().optional().default(true),
});

export const breakEntrySchema = z.object({
  dayOfWeek: z.coerce.number().int().min(0).max(6),
  startTime: timeOnly,
  endTime: timeOnly,
  label: optionalText(60),
});

export const scheduleBulkSchema = z.object({
  schedules: z.array(scheduleEntrySchema).max(21),
  breaks: z.array(breakEntrySchema).max(42),
});

export const timeOffCreateSchema = z
  .object({
    startAt: isoDate,
    endAt: isoDate,
    type: z.enum(TIME_OFF_TYPES),
    reason: trimmed(2, 500),
  })
  .refine((v) => new Date(v.endAt) > new Date(v.startAt), { message: 'End must be after start', path: ['endAt'] });

export const timeOffDecisionSchema = z.object({
  status: z.enum(['APPROVED', 'REJECTED']),
  note: optionalText(300),
});

// ── Checkout & orders ─────────────────────────────────────────────────────
export const cartItemSchema = z.object({
  variantId: uuid,
  quantity: z.coerce.number().int().min(1).max(50),
});

export const quoteSchema = z.object({
  items: z.array(cartItemSchema).min(1).max(50),
  fulfillmentType: z.enum(FULFILLMENT_TYPES).default('DELIVERY'),
  couponCode: z.string().trim().max(40).optional().or(z.literal('')),
});

export const shippingAddressSchema = z.object({
  recipientName: trimmed(2, 100),
  phone: z.string().trim().regex(/^[0-9+\-() ]{7,20}$/),
  line1: trimmed(3, 160),
  line2: optionalText(160),
  subdistrict: trimmed(1, 80),
  district: trimmed(1, 80),
  province: trimmed(1, 80),
  postalCode: z.string().trim().regex(/^\d{5}$/),
});

export const orderCreateSchema = quoteSchema.extend({
  addressId: uuid.optional(),
  shippingAddress: shippingAddressSchema.optional(),
  customerNote: optionalText(500),
  paymentMethod: z.enum(PAYMENT_METHODS).default('BANK_TRANSFER'),
});

// ── Booking ────────────────────────────────────────────────────────────────
export const availabilityQuerySchema = z.object({
  serviceId: uuid,
  date: dateOnly,
  staffId: z.preprocess(emptyToUndefined, uuid.optional()),
});

export const bookingQuoteSchema = z.object({
  serviceId: uuid,
  couponCode: z.string().trim().max(40).optional().or(z.literal('')),
});

export const holdCreateSchema = z.object({
  serviceId: uuid,
  staffId: uuid.optional().nullable(),
  startAt: isoDate,
  idempotencyKey: z.string().trim().min(8).max(80).optional(),
});

export const appointmentCreateSchema = z.object({
  holdId: uuid,
  couponCode: z.string().trim().max(40).optional().or(z.literal('')),
  customerNotes: optionalText(500),
  paymentMethod: z.enum(PAYMENT_METHODS).optional(),
  idempotencyKey: z.string().trim().min(8).max(80),
});

export const rescheduleSchema = z.object({
  staffId: uuid.optional().nullable(),
  startAt: isoDate,
});

export const appointmentStatusSchema = z.object({
  status: z.string(),
  note: optionalText(500),
});

// ── Payments ───────────────────────────────────────────────────────────────
export const paymentSubmitSchema = z.object({
  transferReference: z.string().trim().min(4).max(80).optional().or(z.literal('')),
  note: optionalText(300),
});

export const rejectSchema = z.object({ reason: trimmed(3, 500) });
export const cancelSchema = z.object({ reason: optionalText(500) });
export const refundSchema = z.object({
  amount: moneyString.optional(),
  reason: trimmed(3, 500),
});
export const orderStatusSchema = z.object({ status: z.string(), note: optionalText(500) });

// ── Promotions, rewards, settings ─────────────────────────────────────────
export const couponSchema = z
  .object({
    code: z.string().trim().toUpperCase().regex(/^[A-Z0-9_-]{3,30}$/, 'Use 3–30 letters, numbers, - or _'),
    name: trimmed(2, 120),
    description: optionalText(500),
    type: z.enum(COUPON_TYPES),
    value: moneyString,
    minSpend: moneyString.optional().default('0.00'),
    maxDiscount: moneyString.optional().nullable(),
    scope: z.enum(COUPON_SCOPES).default('ALL'),
    targetId: uuid.optional().nullable(),
    startsAt: isoDate,
    endsAt: isoDate,
    usageLimit: z.coerce.number().int().min(1).max(1_000_000).optional().nullable(),
    perCustomerLimit: z.coerce.number().int().min(1).max(100).optional().nullable(),
    membershipOnly: z.boolean().optional().default(false),
    isActive: z.boolean().optional().default(true),
  })
  .superRefine((value, ctx) => {
    const amount = Number(value.value);
    if (value.type === 'PERCENTAGE' && (amount <= 0 || amount > 100)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Percentage must be between 0 and 100', path: ['value'] });
    }
    if (value.type === 'FIXED_AMOUNT' && amount <= 0) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Fixed discount must be greater than 0', path: ['value'] });
    }
    if (new Date(value.endsAt) <= new Date(value.startsAt)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'End date must be after start date', path: ['endsAt'] });
    }
    if (value.scope !== 'ALL' && value.targetId === undefined) {
      // undefined targetId with a scope means "any item in that scope"; explicit null is treated the same.
      value.targetId = null;
    }
  });
export const couponUpdateSchema = z.object({
  name: trimmed(2, 120).optional(),
  description: optionalText(500),
  isActive: z.boolean().optional(),
  startsAt: isoDate.optional(),
  endsAt: isoDate.optional(),
  usageLimit: z.coerce.number().int().min(1).max(1_000_000).optional().nullable(),
  perCustomerLimit: z.coerce.number().int().min(1).max(100).optional().nullable(),
  maxDiscount: moneyString.optional().nullable(),
  minSpend: moneyString.optional(),
});

export const rewardSchema = z.object({
  name: trimmed(2, 120),
  description: trimmed(3, 500),
  pointsCost: z.coerce.number().int().min(1).max(1_000_000),
  value: moneyString,
  minSpend: moneyString.optional().default('0.00'),
  validityDays: z.coerce.number().int().min(1).max(365).optional().default(30),
  isActive: z.boolean().optional().default(true),
});
export const rewardRedeemSchema = z.object({ rewardId: uuid });
export const pointsAdjustSchema = z.object({
  points: z.coerce.number().int().min(-1_000_000).max(1_000_000).refine((v) => v !== 0, 'Points cannot be zero'),
  description: trimmed(3, 300),
});

export const testimonialSchema = z.object({
  customerName: trimmed(2, 80),
  caption: optionalText(120),
  quote: trimmed(10, 600),
  rating: z.coerce.number().int().min(1).max(5).optional().default(5),
  isFeatured: z.boolean().optional().default(true),
  isActive: z.boolean().optional().default(true),
  sortOrder: z.coerce.number().int().min(0).max(999).optional().default(0),
});

export type TestimonialInput = z.infer<typeof testimonialSchema>;

export const contactMessageSchema = z.object({
  name: trimmed(2, 100),
  email: emailSchema,
  phone: phoneSchema,
  subject: trimmed(2, 140),
  message: trimmed(10, 3000),
});
export type ContactMessageInput = z.infer<typeof contactMessageSchema>;

export const inventoryAdjustSchema = z.object({
  type: z.enum(['PURCHASE_IN', 'RETURN_IN', 'ADJUSTMENT']),
  quantity: z.coerce.number().int().min(-1_000_000).max(1_000_000).refine((v) => v !== 0, 'Quantity cannot be zero'),
  note: trimmed(3, 300),
  unitCost: moneyString.optional(),
  supplierId: uuid.optional().nullable(),
});
export type InventoryAdjustInput = z.infer<typeof inventoryAdjustSchema>;

export const supplierSchema = z.object({
  name: trimmed(2, 120),
  contactName: optionalText(100),
  email: z.union([emailSchema, z.literal('')]).optional(),
  phone: optionalText(30),
  address: optionalText(300),
  notes: optionalText(500),
  isActive: z.boolean().optional().default(true),
});

export const settingsPatchSchema = z.object({
  settings: z.record(z.string(), z.union([z.string().max(2000), z.number(), z.boolean()])),
});
export type SettingsPatchInput = z.infer<typeof settingsPatchSchema>;

export const paginationQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  search: z.string().trim().max(100).optional(),
});

// ── Reviews ────────────────────────────────────────────────────────────────
export const reviewTargetTypeSchema = z.enum(['PRODUCT', 'SERVICE']);
export type ReviewTargetTypeInput = z.infer<typeof reviewTargetTypeSchema>;

export const reviewStatusSchema = z.enum(['PENDING', 'APPROVED', 'REJECTED']);

export const reviewCreateSchema = z.object({
  targetType: reviewTargetTypeSchema,
  targetId: uuid,
  rating: z.coerce.number().int().min(1).max(5),
  comment: trimmed(10, 1000),
});
export type ReviewCreateInput = z.infer<typeof reviewCreateSchema>;

export const reviewPatchSchema = z
  .object({
    rating: z.coerce.number().int().min(1).max(5).optional(),
    comment: trimmed(10, 1000).optional(),
  })
  .refine((value) => value.rating !== undefined || value.comment !== undefined, 'Provide a rating or a comment');
export type ReviewPatchInput = z.infer<typeof reviewPatchSchema>;

export const reviewModerationSchema = z.object({ status: z.enum(['APPROVED', 'REJECTED']) });
export type ReviewModerationInput = z.infer<typeof reviewModerationSchema>;

export const reviewListQuerySchema = z.object({
  targetType: reviewTargetTypeSchema,
  targetId: uuid,
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(10),
});
export type ReviewListQuery = z.infer<typeof reviewListQuerySchema>;

export const reviewAdminQuerySchema = z.object({
  status: reviewStatusSchema.optional(),
  targetType: reviewTargetTypeSchema.optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});
export type ReviewAdminQuery = z.infer<typeof reviewAdminQuerySchema>;

// ── Convenience helpers used by both API and web ──────────────────────────
export const slugify = (value: string): string =>
  value
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 100);
