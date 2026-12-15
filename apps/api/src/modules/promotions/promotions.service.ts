import { BadRequestException, ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { and, desc, eq, ilike, or, sql } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import {
  calculateCouponDiscountMinor,
  couponEligibleSubtotal,
  toMinor,
  type CouponLine,
  type CouponScope,
} from '@serein/shared';
import { DB } from '../../db/client';
import type { Database } from '../../db/client';
import { coupons, couponRedemptions, memberships, products, services } from '../../db/schema';
import type { AuthUser, RequestMeta } from '../../common/types';
import { AuditService } from '../audit/audit.service';

export interface CouponEvaluationInput {
  code: string;
  businessId: string;
  customerId: string | null;
  scope: Exclude<CouponScope, 'ALL'>;
  lines: CouponLine[];
  subtotalMinor: number;
}

export type CouponEvaluation =
  | {
      ok: true;
      coupon: typeof coupons.$inferSelect;
      discountMinor: number;
      message: string;
    }
  | { ok: false; code: string; error: string };

@Injectable()
export class PromotionsService {
  constructor(
    @Inject(DB) private readonly db: Database,
    private readonly audit: AuditService,
  ) {}

  /**
   * Validates eligibility and computes the discount. When `lock` is true the
   * coupon row is selected FOR UPDATE, which serialises redemption count checks
   * with the caller's insert of a redemption row (prevents over-redemption).
   */
  async evaluate(
    input: CouponEvaluationInput,
    client: Database | any = this.db,
    lock = false,
  ): Promise<CouponEvaluation> {
    const code = input.code.trim().toUpperCase();
    if (!code) return { ok: false, code: 'COUPON_EMPTY', error: 'Enter a coupon code.' };
    const base = client.select().from(coupons).where(and(eq(coupons.code, code), eq(coupons.businessId, input.businessId))).limit(1);
    const rows = lock ? await base.for('update') : await base;
    const coupon = rows[0] as typeof coupons.$inferSelect | undefined;
    if (!coupon || !coupon.isActive) return { ok: false, code: 'COUPON_INVALID', error: 'This coupon code is not valid.' };

    const now = new Date();
    if (now < coupon.startsAt) return { ok: false, code: 'COUPON_NOT_STARTED', error: 'This coupon is not active yet.' };
    if (now > coupon.endsAt) return { ok: false, code: 'COUPON_EXPIRED', error: 'This coupon has expired.' };
    if (coupon.scope !== 'ALL' && coupon.scope !== input.scope) {
      return {
        ok: false,
        code: 'COUPON_SCOPE_MISMATCH',
        error: coupon.scope === 'SERVICE' ? 'This coupon can only be used on services.' : 'This coupon can only be used on products.',
      };
    }
    if (coupon.membershipOnly) {
      if (!input.customerId) return { ok: false, code: 'COUPON_MEMBERS_ONLY', error: 'Sign in to use this members-only coupon.' };
      const [membership] = await client.select({ id: memberships.id }).from(memberships).where(eq(memberships.customerId, input.customerId)).limit(1);
      if (!membership) return { ok: false, code: 'COUPON_MEMBERS_ONLY', error: 'This coupon is available to members only.' };
    }
    if (coupon.perCustomerLimit !== null && !input.customerId) {
      return { ok: false, code: 'COUPON_LOGIN_REQUIRED', error: 'Sign in to use this coupon.' };
    }
    if (coupon.usageLimit !== null) {
      const [usage] = await client.select({ count: sql<number>`count(*)::int` }).from(couponRedemptions).where(eq(couponRedemptions.couponId, coupon.id));
      if (Number(usage?.count ?? 0) >= coupon.usageLimit) {
        return { ok: false, code: 'COUPON_EXHAUSTED', error: 'This coupon has reached its usage limit.' };
      }
    }
    if (coupon.perCustomerLimit !== null && input.customerId) {
      const [usage] = await client
        .select({ count: sql<number>`count(*)::int` })
        .from(couponRedemptions)
        .where(and(eq(couponRedemptions.couponId, coupon.id), eq(couponRedemptions.customerId, input.customerId)));
      if (Number(usage?.count ?? 0) >= coupon.perCustomerLimit) {
        return { ok: false, code: 'COUPON_CUSTOMER_LIMIT', error: 'You have already used this coupon the maximum number of times.' };
      }
    }
    const minSpend = toMinor(coupon.minSpend);
    if (input.subtotalMinor < minSpend) {
      return {
        ok: false,
        code: 'COUPON_MIN_SPEND',
        error: `This coupon requires a minimum spend of ฿${(minSpend / 100).toLocaleString('en-US', { minimumFractionDigits: 2 })}.`,
      };
    }
    const eligibleSubtotal = couponEligibleSubtotal(
      { scope: coupon.scope, targetId: coupon.targetId },
      input.lines,
    );
    if (eligibleSubtotal <= 0) {
      return { ok: false, code: 'COUPON_NOT_APPLICABLE', error: 'This coupon does not apply to the items in your selection.' };
    }
    const discountMinor = calculateCouponDiscountMinor(coupon, eligibleSubtotal);
    if (discountMinor <= 0) return { ok: false, code: 'COUPON_NOT_APPLICABLE', error: 'This coupon does not apply to your selection.' };
    const label = coupon.type === 'PERCENTAGE' ? `${Number(coupon.value)}% off` : `฿${Number(coupon.value).toLocaleString('en-US')} off`;
    return { ok: true, coupon, discountMinor, message: `${coupon.code} applied — ${label}` };
  }

  // ── Admin CRUD ───────────────────────────────────────────────────────────
  async list(actor: AuthUser, query: { page: number; limit: number; search?: string; status?: string }) {
    const conditions = [eq(coupons.businessId, actor.businessId)];
    if (query.search) {
      const term = `%${query.search}%`;
      conditions.push(or(ilike(coupons.code, term), ilike(coupons.name, term))!);
    }
    if (query.status === 'active') {
      const now = new Date();
      conditions.push(eq(coupons.isActive, true));
      conditions.push(sql`${coupons.startsAt} <= ${now} AND ${coupons.endsAt} >= ${now}`);
    } else if (query.status === 'inactive') conditions.push(eq(coupons.isActive, false));
    else if (query.status === 'expired') conditions.push(sql`${coupons.endsAt} < ${new Date()}`);
    const where = and(...conditions);
    const refundedSql = sql<number>`(select count(*)::int from ${couponRedemptions} where ${couponRedemptions.couponId} = ${coupons.id})`;
    const [rows, countRows] = await Promise.all([
      this.db
        .select({ coupon: coupons, redeemedCount: refundedSql })
        .from(coupons)
        .where(where)
        .orderBy(desc(coupons.createdAt))
        .limit(query.limit)
        .offset((query.page - 1) * query.limit),
      this.db.select({ total: sql<number>`count(*)::int` }).from(coupons).where(where),
    ]);
    const total = Number(countRows[0]?.total ?? 0);
    const now = new Date();
    return {
      items: rows.map(({ coupon, redeemedCount }) => ({
        ...coupon,
        redeemedCount: Number(redeemedCount),
        startsAt: coupon.startsAt.toISOString(),
        endsAt: coupon.endsAt.toISOString(),
        createdAt: coupon.createdAt.toISOString(),
        computedStatus: !coupon.isActive ? 'inactive' : now < coupon.startsAt ? 'scheduled' : now > coupon.endsAt ? 'expired' : 'active',
      })),
      page: query.page,
      limit: query.limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / query.limit)),
    };
  }

  async create(actor: AuthUser, input: Record<string, any>, meta: RequestMeta) {
    const code = String(input.code).toUpperCase();
    const [existing] = await this.db.select({ id: coupons.id }).from(coupons).where(eq(coupons.code, code)).limit(1);
    if (existing) throw new ConflictException({ code: 'COUPON_CODE_IN_USE', message: `Coupon code ${code} already exists.` });
    if (input.targetId) await this.assertTarget(actor, input.scope, input.targetId);
    const id = randomUUID();
    await this.db.insert(coupons).values({
      id,
      businessId: actor.businessId,
      code,
      name: input.name,
      description: input.description || null,
      type: input.type,
      value: input.value,
      minSpend: input.minSpend ?? '0.00',
      maxDiscount: input.maxDiscount || null,
      scope: input.scope ?? 'ALL',
      targetId: input.targetId || null,
      startsAt: new Date(input.startsAt),
      endsAt: new Date(input.endsAt),
      usageLimit: input.usageLimit ?? null,
      perCustomerLimit: input.perCustomerLimit ?? null,
      membershipOnly: input.membershipOnly ?? false,
      isActive: input.isActive ?? true,
    });
    await this.audit.log({ actor, action: 'coupon.created', entityType: 'coupon', entityId: id, summary: `${code} — ${input.name}`, after: { code, type: input.type, value: input.value }, meta });
    return this.list(actor, { page: 1, limit: 100 }).then((result) => result.items.find((item) => item.id === id));
  }

  async update(actor: AuthUser, id: string, input: Record<string, any>, meta: RequestMeta) {
    const result = await this.db.transaction(async (tx) => {
      const locked = await tx.select().from(coupons).where(and(eq(coupons.id, id), eq(coupons.businessId, actor.businessId))).for('update');
      const existing = locked[0];
      if (!existing) throw new NotFoundException({ code: 'COUPON_NOT_FOUND', message: 'Coupon not found.' });
      const startsAt = input.startsAt ? new Date(input.startsAt) : existing.startsAt;
      const endsAt = input.endsAt ? new Date(input.endsAt) : existing.endsAt;
      if (endsAt <= startsAt) throw new BadRequestException({ code: 'INVALID_COUPON_DATES', message: 'End date must be after the start date.' });
      if (input.usageLimit !== undefined && input.usageLimit !== null) {
        const [usage] = await tx.select({ count: sql<number>`count(*)::int` }).from(couponRedemptions).where(eq(couponRedemptions.couponId, id));
        if (input.usageLimit < Number(usage?.count ?? 0)) {
          throw new BadRequestException({ code: 'USAGE_LIMIT_TOO_LOW', message: `Usage limit cannot be lower than the ${Number(usage?.count ?? 0)} existing redemptions.` });
        }
      }
      await tx
        .update(coupons)
        .set({
          ...(input.name !== undefined ? { name: input.name } : {}),
          ...(input.description !== undefined ? { description: input.description || null } : {}),
          ...(input.startsAt !== undefined ? { startsAt } : {}),
          ...(input.endsAt !== undefined ? { endsAt } : {}),
          ...(input.usageLimit !== undefined ? { usageLimit: input.usageLimit } : {}),
          ...(input.perCustomerLimit !== undefined ? { perCustomerLimit: input.perCustomerLimit } : {}),
          ...(input.maxDiscount !== undefined ? { maxDiscount: input.maxDiscount || null } : {}),
          ...(input.minSpend !== undefined ? { minSpend: input.minSpend } : {}),
          ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
        })
        .where(eq(coupons.id, id));
      await this.audit.log({ actor, action: 'coupon.updated', entityType: 'coupon', entityId: id, summary: `${existing.code} — ${input.name ?? existing.name}`, before: { isActive: existing.isActive, usageLimit: existing.usageLimit, endsAt: existing.endsAt.toISOString() }, after: input, meta }, tx);
      return { code: existing.code };
    });
    return this.list(actor, { page: 1, limit: 100, search: result.code }).then((res) => res.items.find((item) => item.id === id));
  }

  private async assertTarget(actor: AuthUser, scope: string, targetId: string) {
    if (scope === 'PRODUCT') {
      const [row] = await this.db.select({ id: products.id }).from(products).where(and(eq(products.id, targetId), eq(products.businessId, actor.businessId))).limit(1);
      if (!row) throw new BadRequestException({ code: 'TARGET_NOT_FOUND', message: 'The selected product does not exist.' });
    } else if (scope === 'SERVICE') {
      const [row] = await this.db.select({ id: services.id }).from(services).where(and(eq(services.id, targetId), eq(services.businessId, actor.businessId))).limit(1);
      if (!row) throw new BadRequestException({ code: 'TARGET_NOT_FOUND', message: 'The selected service does not exist.' });
    }
  }
}
