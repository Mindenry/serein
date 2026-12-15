import { describe, expect, it } from 'vitest';
import {
  addMinor,
  calculateCouponDiscountMinor,
  couponEligibleSubtotal,
  formatTHB,
  fromMinor,
  multiplyMinor,
  percentageOf,
  percentToBasisPoints,
  rangesOverlap,
  timeToMinutes,
  toMinor,
} from '../src/index';

describe('money helpers (integer satang)', () => {
  it('parses and formats decimal strings without floating point drift', () => {
    expect(toMinor('2490.00')).toBe(249000);
    expect(toMinor('19.99')).toBe(1999);
    expect(toMinor(2490)).toBe(249000);
    // Binary floating-point drift is rejected rather than silently rounded.
    expect(() => toMinor(0.1 + 0.2)).toThrow();
    expect(() => toMinor(12.345)).toThrow();
    expect(fromMinor(1999)).toBe('19.99');
    expect(fromMinor(5)).toBe('0.05');
    expect(fromMinor(-1250)).toBe('-12.50');
  });

  it('rejects malformed or over-precise amounts', () => {
    expect(() => toMinor('12.345')).toThrow();
    expect(() => toMinor('abc')).toThrow();
    expect(toMinor(' 7 ')).toBe(700);
    expect(() => toMinor(Number.NaN)).toThrow();
    expect(() => fromMinor(1.5)).toThrow();
  });

  it('applies percentages and multiplication using integers', () => {
    expect(percentToBasisPoints('10.00')).toBe(1000);
    expect(percentageOf(249000, 1000)).toBe(24900);
    expect(percentageOf(999, 333)).toBe(33);
    expect(multiplyMinor(249000, 2)).toBe(498000);
    expect(addMinor(1000, 2500, -500)).toBe(3000);
    expect(() => multiplyMinor(100, 1.5)).toThrow();
  });

  it('formats THB for display', () => {
    expect(formatTHB(12469800)).toContain('124,698.00');
    expect(formatTHB(150000, { decimals: false })).toContain('1,500');
  });
});

describe('coupon calculation', () => {
  const percentCoupon = { type: 'PERCENTAGE' as const, value: '10.00', maxDiscount: '300.00', scope: 'ALL' as const, targetId: null };
  const fixedCoupon = { type: 'FIXED_AMOUNT' as const, value: '150.00', maxDiscount: null, scope: 'PRODUCT' as const, targetId: 'product-a' };

  it('calculates a capped percentage discount', () => {
    expect(calculateCouponDiscountMinor(percentCoupon, 50000)).toBe(5000);
    expect(calculateCouponDiscountMinor(percentCoupon, 500000)).toBe(30000);
  });

  it('calculates fixed discounts only against eligible items and never exceeds the basket', () => {
    expect(couponEligibleSubtotal(fixedCoupon, [
      { targetId: 'product-a', lineTotalMinor: 10000 },
      { targetId: 'product-b', lineTotalMinor: 90000 },
    ])).toBe(10000);
    expect(calculateCouponDiscountMinor(fixedCoupon, 10000)).toBe(10000);
    expect(calculateCouponDiscountMinor(fixedCoupon, 0)).toBe(0);
  });
});

describe('time helpers', () => {
  it('converts clock times and detects overlaps', () => {
    expect(timeToMinutes('09:30')).toBe(570);
    expect(timeToMinutes('13:00:00')).toBe(780);
    expect(rangesOverlap(600, 690, 660, 720)).toBe(true);
    expect(rangesOverlap(600, 660, 660, 720)).toBe(false);
    expect(() => timeToMinutes('25:00')).toThrow();
  });
});
