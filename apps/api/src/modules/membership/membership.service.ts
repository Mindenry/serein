import { ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { and, desc, eq, ilike, or, sql, isNull, lte } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { MEMBERSHIP_TIER_THRESHOLDS, type LoyaltyTier } from '@serein/shared';
import { DB } from '../../db/client';
import type { Database } from '../../db/client';
import {
  coupons,
  loyaltyTransactions,
  memberships,
  rewardRedemptions,
  rewards,
  users,
} from '../../db/schema';
import type { AuthUser, RequestMeta } from '../../common/types';
import { randomCode } from '../../common/ids';
import { AuditService } from '../audit/audit.service';
import { NotificationsService } from '../notifications/notifications.service';
import { SettingsService } from '../settings/settings.service';

function tierForLifetime(lifetimePoints: number): LoyaltyTier {
  if (lifetimePoints >= MEMBERSHIP_TIER_THRESHOLDS.GOLD) return 'GOLD';
  if (lifetimePoints >= MEMBERSHIP_TIER_THRESHOLDS.SILVER) return 'SILVER';
  return 'MEMBER';
}

@Injectable()
export class MembershipService {
  constructor(
    @Inject(DB) private readonly db: Database,
    private readonly settings: SettingsService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
  ) {}

  async ensureMembership(customerId: string, client: Database | any = this.db) {
    const [existing] = await client.select().from(memberships).where(eq(memberships.customerId, customerId)).limit(1);
    if (existing) return existing;
    const row = { id: randomUUID(), customerId, tier: 'MEMBER' as LoyaltyTier, pointsBalance: 0, lifetimePoints: 0 };
    await client.insert(memberships).values(row);
    return { ...row, createdAt: new Date(), updatedAt: new Date() };
  }

  async summary(customerId: string) {
    const membership = await this.ensureMembership(customerId);
    const businessId = await this.customerBusinessId(customerId);
    if (!businessId) throw new NotFoundException({ code: 'CUSTOMER_NOT_FOUND', message: 'Customer account not found.' });
    const [earnRate, expiryDays] = await Promise.all([
      this.settings.getNumber(businessId, 'membershipEarnThbPerPoint'),
      this.settings.getNumber(businessId, 'membershipExpireDays'),
    ]);
    const transactions = await this.db
      .select()
      .from(loyaltyTransactions)
      .where(eq(loyaltyTransactions.customerId, customerId))
      .orderBy(desc(loyaltyTransactions.createdAt))
      .limit(50);
    let nextTier: { tier: LoyaltyTier; pointsNeeded: number } | null = null;
    if (membership.tier === 'MEMBER') {
      nextTier = { tier: 'SILVER', pointsNeeded: Math.max(0, MEMBERSHIP_TIER_THRESHOLDS.SILVER - membership.lifetimePoints) };
    } else if (membership.tier === 'SILVER') {
      nextTier = { tier: 'GOLD', pointsNeeded: Math.max(0, MEMBERSHIP_TIER_THRESHOLDS.GOLD - membership.lifetimePoints) };
    }
    return {
      id: membership.id,
      tier: membership.tier,
      pointsBalance: membership.pointsBalance,
      lifetimePoints: membership.lifetimePoints,
      nextTier,
      earnRateThbPerPoint: earnRate,
      expiryDays,
      transactions: transactions.map((row) => ({
        id: row.id,
        type: row.type,
        points: row.points,
        description: row.description,
        createdAt: row.createdAt.toISOString(),
        expiresAt: row.expiresAt ? row.expiresAt.toISOString() : null,
      })),
    };
  }

  private async customerBusinessId(customerId: string): Promise<string | null> {
    const [row] = await this.db.select({ businessId: users.businessId }).from(users).where(eq(users.id, customerId)).limit(1);
    return row?.businessId ?? null;
  }

  /**
   * Awards points for a completed, fully paid order. Idempotent: the unique
   * (order_id, type) index plus the explicit existence check prevent duplicates.
   */
  async awardOrderPoints(
    client: any,
    input: { orderId: string; customerId: string; totalMinor: number; businessId: string; actor?: AuthUser | null; meta?: RequestMeta },
  ): Promise<number> {
    const [existing] = await client
      .select({ id: loyaltyTransactions.id })
      .from(loyaltyTransactions)
      .where(and(eq(loyaltyTransactions.orderId, input.orderId), eq(loyaltyTransactions.type, 'EARN')))
      .limit(1);
    if (existing) return 0;

    const earnRate = await this.settings.getNumber(input.businessId, 'membershipEarnThbPerPoint');
    const expiryDays = await this.settings.getNumber(input.businessId, 'membershipExpireDays');
    const points = Math.floor(input.totalMinor / 100 / earnRate);
    if (points <= 0) return 0;

    const locked = await client.select().from(memberships).where(eq(memberships.customerId, input.customerId)).for('update');
    let membership = locked[0];
    if (!membership) {
      membership = await this.ensureMembership(input.customerId, client);
    }
    const expiresAt = new Date(Date.now() + expiryDays * 86_400_000);
    await client.insert(loyaltyTransactions).values({
      id: randomUUID(),
      membershipId: membership.id,
      customerId: input.customerId,
      type: 'EARN',
      points,
      orderId: input.orderId,
      description: `Points earned from order (฿${(input.totalMinor / 100).toLocaleString('en-US', { minimumFractionDigits: 2 })})`,
      expiresAt,
    });
    const newBalance = membership.pointsBalance + points;
    const newLifetime = membership.lifetimePoints + points;
    await client
      .update(memberships)
      .set({ pointsBalance: newBalance, lifetimePoints: newLifetime, tier: tierForLifetime(newLifetime) })
      .where(eq(memberships.id, membership.id));
    await this.notifications.create(
      {
        userId: input.customerId,
        type: 'LOYALTY_EARNED',
        title: `You earned ${points} points`,
        message: `Your completed order added ${points} points to your membership.`,
        link: '/account/membership',
      },
      client,
    );
    return points;
  }

  /** Reverses points awarded for an order when the order is fully refunded. */
  async reverseOrderPoints(client: any, orderId: string, customerId: string, actor: AuthUser, meta: RequestMeta, description = 'Points reversed for refunded order'): Promise<void> {
    const [earned] = await client
      .select()
      .from(loyaltyTransactions)
      .where(and(eq(loyaltyTransactions.orderId, orderId), eq(loyaltyTransactions.type, 'EARN')))
      .limit(1);
    if (!earned) return;
    const [reversed] = await client
      .select({ id: loyaltyTransactions.id })
      .from(loyaltyTransactions)
      .where(and(eq(loyaltyTransactions.orderId, orderId), eq(loyaltyTransactions.type, 'REVERSAL')))
      .limit(1);
    if (reversed) return;

    const locked = await client.select().from(memberships).where(eq(memberships.customerId, customerId)).for('update');
    const membership = locked[0];
    if (!membership) return;
    const deduct = Math.min(membership.pointsBalance, earned.points);
    await client.insert(loyaltyTransactions).values({
      id: randomUUID(),
      membershipId: membership.id,
      customerId,
      type: 'REVERSAL',
      points: -deduct,
      orderId,
      description,
      createdBy: actor.id,
    });
    await client
      .update(memberships)
      .set({ pointsBalance: membership.pointsBalance - deduct, lifetimePoints: Math.max(0, membership.lifetimePoints - earned.points), tier: tierForLifetime(Math.max(0, membership.lifetimePoints - earned.points)) })
      .where(eq(memberships.id, membership.id));
    await this.audit.log(
      { actor, action: 'loyalty.points_reversed', entityType: 'membership', entityId: membership.id, summary: `${deduct} points reversed for order ${orderId}`, meta },
      client,
    );
  }

  /** Expires earn lots past their expiry date. Run from a scheduled job. */
  async expirePoints(): Promise<{ expiredLots: number; pointsExpired: number }> {
    return this.db.transaction(async (tx) => {
      const due = await tx
        .select()
        .from(loyaltyTransactions)
        .where(and(eq(loyaltyTransactions.type, 'EARN'), isNull(loyaltyTransactions.expiredAt), lte(loyaltyTransactions.expiresAt, new Date())));
      let pointsExpired = 0;
      const membershipCache = new Map<string, typeof memberships.$inferSelect>();
      for (const lot of due) {
        if (lot.points <= 0 || !lot.expiresAt) continue;
        let membership = membershipCache.get(lot.membershipId);
        if (!membership) {
          const locked = await tx.select().from(memberships).where(eq(memberships.id, lot.membershipId)).for('update');
          if (!locked[0]) continue;
          membership = locked[0];
          membershipCache.set(lot.membershipId, membership);
        }
        const deduct = Math.min(membership.pointsBalance, lot.points);
        await tx.update(loyaltyTransactions).set({ expiredAt: new Date() }).where(eq(loyaltyTransactions.id, lot.id));
        if (deduct > 0) {
          await tx.insert(loyaltyTransactions).values({
            id: randomUUID(),
            membershipId: membership.id,
            customerId: membership.customerId,
            type: 'EXPIRE',
            points: -deduct,
            description: 'Points expired under the membership expiry policy',
          });
          membership.pointsBalance -= deduct;
          await tx.update(memberships).set({ pointsBalance: membership.pointsBalance }).where(eq(memberships.id, membership.id));
          pointsExpired += deduct;
        }
      }
      return { expiredLots: due.length, pointsExpired };
    });
  }

  async listRewardsForCustomer(customerId: string) {
    const membership = await this.ensureMembership(customerId);
    const active = await this.db.select().from(rewards).where(eq(rewards.isActive, true)).orderBy(rewards.pointsCost);
    const redemptions = await this.db
      .select({
        id: rewardRedemptions.id,
        rewardName: rewardRedemptions.rewardName,
        pointsSpent: rewardRedemptions.pointsSpent,
        status: rewardRedemptions.status,
        redeemedAt: rewardRedemptions.redeemedAt,
        expiresAt: rewardRedemptions.expiresAt,
        couponCode: coupons.code,
      })
      .from(rewardRedemptions)
      .innerJoin(coupons, eq(coupons.id, rewardRedemptions.couponId))
      .where(eq(rewardRedemptions.customerId, customerId))
      .orderBy(desc(rewardRedemptions.redeemedAt));
    return {
      pointsBalance: membership.pointsBalance,
      rewards: active.map((reward) => ({
        id: reward.id,
        name: reward.name,
        description: reward.description,
        pointsCost: reward.pointsCost,
        value: reward.value,
        minSpend: reward.minSpend,
        validityDays: reward.validityDays,
        isActive: reward.isActive,
        canRedeem: membership.pointsBalance >= reward.pointsCost,
      })),
      redemptions: redemptions.map((row) => ({
        ...row,
        redeemedAt: row.redeemedAt.toISOString(),
        expiresAt: row.expiresAt.toISOString(),
      })),
    };
  }

  async redeemReward(user: AuthUser, rewardId: string, meta: RequestMeta) {
    const result = await this.db.transaction(async (tx) => {
      const [reward] = await tx.select().from(rewards).where(and(eq(rewards.id, rewardId), eq(rewards.isActive, true))).limit(1);
      if (!reward) throw new NotFoundException({ code: 'REWARD_NOT_FOUND', message: 'Reward not found or no longer available.' });
      let locked = await tx.select().from(memberships).where(eq(memberships.customerId, user.id)).for('update');
      if (!locked[0]) {
        await this.ensureMembership(user.id, tx);
        locked = await tx.select().from(memberships).where(eq(memberships.customerId, user.id)).for('update');
      }
      const membership = locked[0];
      if (membership.pointsBalance < reward.pointsCost) {
        throw new ConflictException({
          code: 'INSUFFICIENT_POINTS',
          message: `This reward needs ${reward.pointsCost} points; your balance is ${membership.pointsBalance}.`,
        });
      }
      const now = new Date();
      const expiresAt = new Date(now.getTime() + reward.validityDays * 86_400_000);
      const couponId = randomUUID();
      const redemptionId = randomUUID();
      let code = '';
      for (let attempt = 0; attempt < 8; attempt += 1) {
        code = `SR-${randomCode(6)}`;
        const [existing] = await tx.select({ id: coupons.id }).from(coupons).where(eq(coupons.code, code)).limit(1);
        if (!existing) break;
        if (attempt === 7) throw new ConflictException({ code: 'COUPON_CODE_EXHAUSTED', message: 'Could not allocate a reward code. Please try again.' });
      }
      await tx.insert(coupons).values({
        id: couponId,
        businessId: reward.businessId,
        code,
        name: `Reward · ${reward.name}`,
        description: `Member reward redeemed for ${reward.pointsCost} points`,
        type: 'FIXED_AMOUNT',
        value: reward.value,
        minSpend: reward.minSpend,
        maxDiscount: reward.value,
        scope: 'ALL',
        targetId: null,
        startsAt: now,
        endsAt: expiresAt,
        usageLimit: 1,
        perCustomerLimit: 1,
        membershipOnly: false,
        isActive: true,
      });
      await tx.insert(rewardRedemptions).values({
        id: redemptionId,
        customerId: user.id,
        rewardId: reward.id,
        rewardName: reward.name,
        pointsSpent: reward.pointsCost,
        couponId,
        status: 'ACTIVE',
        redeemedAt: now,
        expiresAt,
      });
      await tx.insert(loyaltyTransactions).values({
        id: randomUUID(),
        membershipId: membership.id,
        customerId: user.id,
        type: 'REDEEM',
        points: -reward.pointsCost,
        description: `Redeemed reward: ${reward.name}`,
      });
      await tx.update(memberships).set({ pointsBalance: membership.pointsBalance - reward.pointsCost }).where(eq(memberships.id, membership.id));
      await this.notifications.create(
        {
          userId: user.id,
          type: 'REWARD_REDEEMED',
          title: 'Reward ready to use',
          message: `Use code ${code} on your next order or booking. It expires ${expiresAt.toLocaleDateString('en-GB')}.`,
          link: '/account/membership',
        },
        tx,
      );
      await this.audit.log(
        { actor: user, action: 'loyalty.reward_redeemed', entityType: 'reward_redemption', entityId: redemptionId, summary: `${reward.name} for ${reward.pointsCost} points (${code})`, meta },
        tx,
      );
      return {
        id: redemptionId,
        rewardName: reward.name,
        pointsSpent: reward.pointsCost,
        status: 'ACTIVE',
        redeemedAt: now.toISOString(),
        expiresAt: expiresAt.toISOString(),
        couponCode: code,
      };
    });
    return result;
  }

  async markRewardCouponUsed(client: any, couponId: string): Promise<void> {
    await client
      .update(rewardRedemptions)
      .set({ status: 'USED' })
      .where(and(eq(rewardRedemptions.couponId, couponId), eq(rewardRedemptions.status, 'ACTIVE')));
  }

  // ── Admin ────────────────────────────────────────────────────────────────
  async listRewardsAdmin(actor: AuthUser) {
    const rows = await this.db.select().from(rewards).where(eq(rewards.businessId, actor.businessId)).orderBy(rewards.pointsCost);
    return rows.map((row) => ({ ...row, createdAt: row.createdAt.toISOString(), updatedAt: row.updatedAt.toISOString() }));
  }

  async createReward(actor: AuthUser, input: Record<string, any>, meta: RequestMeta) {
    const id = randomUUID();
    await this.db.insert(rewards).values({
      id,
      businessId: actor.businessId,
      name: input.name,
      description: input.description,
      pointsCost: input.pointsCost,
      value: input.value,
      minSpend: input.minSpend ?? '0.00',
      validityDays: input.validityDays ?? 30,
      isActive: input.isActive ?? true,
    });
    await this.audit.log({ actor, action: 'reward.created', entityType: 'reward', entityId: id, summary: `${input.name} (${input.pointsCost} pts)`, meta });
    return this.listRewardsAdmin(actor).then((rows) => rows.find((row) => row.id === id));
  }

  async updateReward(actor: AuthUser, id: string, input: Record<string, any>, meta: RequestMeta) {
    const [existing] = await this.db.select().from(rewards).where(and(eq(rewards.id, id), eq(rewards.businessId, actor.businessId))).limit(1);
    if (!existing) throw new NotFoundException({ code: 'REWARD_NOT_FOUND', message: 'Reward not found.' });
    await this.db
      .update(rewards)
      .set({
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(input.description !== undefined ? { description: input.description } : {}),
        ...(input.pointsCost !== undefined ? { pointsCost: input.pointsCost } : {}),
        ...(input.value !== undefined ? { value: input.value } : {}),
        ...(input.minSpend !== undefined ? { minSpend: input.minSpend } : {}),
        ...(input.validityDays !== undefined ? { validityDays: input.validityDays } : {}),
        ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
      })
      .where(eq(rewards.id, id));
    await this.audit.log({ actor, action: 'reward.updated', entityType: 'reward', entityId: id, summary: input.name ?? existing.name, meta });
    return this.listRewardsAdmin(actor).then((rows) => rows.find((row) => row.id === id));
  }

  async listMembers(actor: AuthUser, query: { page: number; limit: number; search?: string }) {
    const conditions = [eq(users.businessId, actor.businessId), eq(users.role, 'CUSTOMER')];
    if (query.search) {
      const term = `%${query.search}%`;
      conditions.push(or(ilike(users.fullName, term), ilike(users.email, term))!);
    }
    const where = and(...conditions);
    const [rows, countRows] = await Promise.all([
      this.db
        .select({
          membershipId: memberships.id,
          customerId: users.id,
          fullName: users.fullName,
          email: users.email,
          phone: users.phone,
          tier: memberships.tier,
          pointsBalance: memberships.pointsBalance,
          lifetimePoints: memberships.lifetimePoints,
          joinedAt: users.createdAt,
        })
        .from(memberships)
        .innerJoin(users, eq(users.id, memberships.customerId))
        .where(where)
        .orderBy(desc(memberships.lifetimePoints))
        .limit(query.limit)
        .offset((query.page - 1) * query.limit),
      this.db
        .select({ total: sql<number>`count(*)::int` })
        .from(memberships)
        .innerJoin(users, eq(users.id, memberships.customerId))
        .where(where),
    ]);
    const total = Number(countRows[0]?.total ?? 0);
    return {
      items: rows.map((row) => ({ ...row, joinedAt: row.joinedAt.toISOString() })),
      page: query.page,
      limit: query.limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / query.limit)),
    };
  }

  async adjustPoints(actor: AuthUser, customerId: string, input: { points: number; description: string }, meta: RequestMeta) {
    const [customer] = await this.db.select().from(users).where(and(eq(users.id, customerId), eq(users.businessId, actor.businessId), eq(users.role, 'CUSTOMER'))).limit(1);
    if (!customer) throw new NotFoundException({ code: 'CUSTOMER_NOT_FOUND', message: 'Customer not found.' });
    const result = await this.db.transaction(async (tx) => {
      let locked = await tx.select().from(memberships).where(eq(memberships.customerId, customerId)).for('update');
      if (!locked[0]) {
        await this.ensureMembership(customerId, tx);
        locked = await tx.select().from(memberships).where(eq(memberships.customerId, customerId)).for('update');
      }
      const membership = locked[0];
      const balance = membership.pointsBalance + input.points;
      if (balance < 0) {
        throw new ConflictException({ code: 'INSUFFICIENT_POINTS', message: `Adjustment would make the balance negative (current balance ${membership.pointsBalance}).` });
      }
      const lifetime = input.points > 0 ? membership.lifetimePoints + input.points : membership.lifetimePoints;
      await tx.insert(loyaltyTransactions).values({
        id: randomUUID(),
        membershipId: membership.id,
        customerId,
        type: 'ADJUST',
        points: input.points,
        description: input.description,
        createdBy: actor.id,
      });
      await tx.update(memberships).set({ pointsBalance: balance, lifetimePoints: lifetime, tier: tierForLifetime(lifetime) }).where(eq(memberships.id, membership.id));
      await this.notifications.create(
        {
          userId: customerId,
          type: 'LOYALTY_ADJUSTED',
          title: input.points > 0 ? `You received ${input.points} points` : `${Math.abs(input.points)} points were deducted`,
          message: input.description,
          link: '/account/membership',
        },
        tx,
      );
      await this.audit.log(
        { actor, action: 'loyalty.points_adjusted', entityType: 'membership', entityId: membership.id, summary: `${input.points > 0 ? '+' : ''}${input.points} points for ${customer.email}: ${input.description}`, meta },
        tx,
      );
      return { customerId, pointsBalance: balance, lifetimePoints: lifetime, tier: tierForLifetime(lifetime), delta: input.points };
    });
    return result;
  }
}
