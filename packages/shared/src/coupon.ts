import { percentageOf, percentToBasisPoints, toMinor } from './money';
import type { CouponScope, CouponType } from './status';

export interface CouponRule {
  type: CouponType;
  value: string | number;
  minSpend: string | number;
  maxDiscount: string | number | null;
  scope: CouponScope;
  targetId: string | null;
}

export interface CouponLine {
  /** Product ID for PRODUCT scope, service ID for SERVICE scope. */
  targetId: string;
  lineTotalMinor: number;
}

/** Returns the portion of the basket a coupon is allowed to discount. */
export function couponEligibleSubtotal(coupon: Pick<CouponRule, 'scope' | 'targetId'>, lines: CouponLine[]): number {
  if (coupon.scope === 'ALL') return lines.reduce((sum, line) => sum + line.lineTotalMinor, 0);
  if (coupon.targetId) {
    return lines.filter((line) => line.targetId === coupon.targetId).reduce((sum, line) => sum + line.lineTotalMinor, 0);
  }
  return lines.reduce((sum, line) => sum + line.lineTotalMinor, 0);
}

/**
 * Integer-only discount calculation. The result is capped by the eligible
 * subtotal so a discount can never make a basket negative.
 */
export function calculateCouponDiscountMinor(coupon: Pick<CouponRule, 'type' | 'value' | 'maxDiscount'>, eligibleSubtotalMinor: number): number {
  if (eligibleSubtotalMinor <= 0) return 0;
  let discount: number;
  if (coupon.type === 'PERCENTAGE') {
    discount = percentageOf(eligibleSubtotalMinor, percentToBasisPoints(coupon.value));
  } else {
    discount = toMinor(coupon.value);
  }
  if (coupon.maxDiscount !== null && coupon.maxDiscount !== undefined && coupon.maxDiscount !== '') {
    discount = Math.min(discount, toMinor(coupon.maxDiscount));
  }
  return Math.max(0, Math.min(discount, eligibleSubtotalMinor));
}
