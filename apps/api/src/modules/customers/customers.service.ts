import { ConflictException, ForbiddenException, Inject, Injectable, NotFoundException, UnauthorizedException } from '@nestjs/common';
import { and, desc, eq, isNull, ilike, or, sql } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { hashPassword, verifyPassword } from '../../common/password';
import { toMinor } from '@serein/shared';
import { DB } from '../../db/client';
import type { Database } from '../../db/client';
import {
  appointments,
  auditLogs,
  customerAddresses,
  customerProfiles,
  memberships,
  orders,
  payments,
  refreshTokens,
  users,
} from '../../db/schema';
import type { AuthUser, RequestMeta } from '../../common/types';
import { AuditService } from '../audit/audit.service';

@Injectable()
export class CustomersService {
  constructor(
    @Inject(DB) private readonly db: Database,
    private readonly audit: AuditService,
  ) {}

  // ── Customer profile ─────────────────────────────────────────────────────
  async getProfile(user: AuthUser) {
    const [row] = await this.db
      .select({
        user: users,
        profile: customerProfiles,
        membership: memberships,
      })
      .from(users)
      .leftJoin(customerProfiles, eq(customerProfiles.userId, users.id))
      .leftJoin(memberships, eq(memberships.customerId, users.id))
      .where(eq(users.id, user.id))
      .limit(1);
    if (!row) throw new NotFoundException({ code: 'PROFILE_NOT_FOUND', message: 'Profile not found.' });
    if (!row.profile) {
      await this.db.insert(customerProfiles).values({ id: randomUUID(), userId: user.id });
    }
    return {
      id: row.user.id,
      email: row.user.email,
      fullName: row.user.fullName,
      phone: row.user.phone,
      dateOfBirth: row.profile?.dateOfBirth ?? null,
      marketingOptIn: row.profile?.marketingOptIn ?? false,
      notes: row.profile?.notes ?? null,
      role: row.user.role,
      loyaltyTier: row.membership?.tier ?? null,
      pointsBalance: row.membership?.pointsBalance ?? 0,
      memberSince: row.user.createdAt.toISOString(),
    };
  }

  async updateProfile(user: AuthUser, input: { fullName?: string; phone?: string; dateOfBirth?: string; marketingOptIn?: boolean; notes?: string }, meta: RequestMeta) {
    const before = await this.getProfile(user);
    await this.db.transaction(async (tx) => {
      await tx
        .update(users)
        .set({
          ...(input.fullName !== undefined ? { fullName: input.fullName } : {}),
          ...(input.phone !== undefined ? { phone: input.phone || null } : {}),
        })
        .where(eq(users.id, user.id));
      await tx
        .insert(customerProfiles)
        .values({ id: randomUUID(), userId: user.id })
        .onConflictDoUpdate({ target: customerProfiles.userId, set: { updatedAt: new Date() } });
      if (input.dateOfBirth !== undefined || input.marketingOptIn !== undefined || input.notes !== undefined) {
        await tx
          .update(customerProfiles)
          .set({
            ...(input.dateOfBirth !== undefined ? { dateOfBirth: input.dateOfBirth || null } : {}),
            ...(input.marketingOptIn !== undefined ? { marketingOptIn: input.marketingOptIn } : {}),
            ...(input.notes !== undefined ? { notes: input.notes || null } : {}),
          })
          .where(eq(customerProfiles.userId, user.id));
      }
      await this.audit.log(
        { actor: user, action: 'customer.profile_updated', entityType: 'user', entityId: user.id, summary: 'Customer updated their profile', before: { fullName: before.fullName, phone: before.phone }, after: input, meta },
        tx,
      );
    });
    return this.getProfile(user);
  }

  async changePassword(user: AuthUser, input: { currentPassword: string; newPassword: string }, meta: RequestMeta) {
    const [row] = await this.db.select({ passwordHash: users.passwordHash }).from(users).where(eq(users.id, user.id)).limit(1);
    if (!row) throw new NotFoundException({ code: 'PROFILE_NOT_FOUND', message: 'Profile not found.' });
    const valid = await verifyPassword(row.passwordHash, input.currentPassword);
    if (!valid) throw new UnauthorizedException({ code: 'INVALID_PASSWORD', message: 'Current password is incorrect.' });
    if (await verifyPassword(row.passwordHash, input.newPassword)) {
      throw new ConflictException({ code: 'PASSWORD_REUSED', message: 'Choose a password different from your current one.' });
    }
    const passwordHash = await hashPassword(input.newPassword);
    await this.db.transaction(async (tx) => {
      await tx.update(users).set({ passwordHash, sessionInvalidBefore: new Date() }).where(eq(users.id, user.id));
      // Revoke every refresh session after a password change.
      await tx.update(refreshTokens).set({ revokedAt: new Date() }).where(and(eq(refreshTokens.userId, user.id), isNull(refreshTokens.revokedAt)));
      await this.audit.log({ actor: user, action: 'auth.password_changed', entityType: 'user', entityId: user.id, summary: 'Password changed; all sessions revoked', meta }, tx);
    });
    return { ok: true, reauthRequired: true };
  }

  // ── Addresses ────────────────────────────────────────────────────────────
  async listAddresses(user: AuthUser) {
    const rows = await this.db
      .select()
      .from(customerAddresses)
      .where(eq(customerAddresses.customerId, user.id))
      .orderBy(desc(customerAddresses.isDefault), desc(customerAddresses.createdAt));
    return rows.map((row) => this.mapAddress(row));
  }

  private mapAddress(row: typeof customerAddresses.$inferSelect) {
    return {
      id: row.id,
      label: row.label,
      recipientName: row.recipientName,
      phone: row.phone,
      line1: row.line1,
      line2: row.line2,
      subdistrict: row.subdistrict,
      district: row.district,
      province: row.province,
      postalCode: row.postalCode,
      isDefault: row.isDefault,
    };
  }

  async createAddress(user: AuthUser, input: Record<string, any>, meta: RequestMeta) {
    const id = randomUUID();
    await this.db.transaction(async (tx) => {
      const [existing] = await tx.select({ count: sql<number>`count(*)::int` }).from(customerAddresses).where(eq(customerAddresses.customerId, user.id));
      const makeDefault = Boolean(input.isDefault) || Number(existing?.count ?? 0) === 0;
      if (makeDefault) await tx.update(customerAddresses).set({ isDefault: false }).where(eq(customerAddresses.customerId, user.id));
      await tx.insert(customerAddresses).values({
        id,
        customerId: user.id,
        label: input.label || 'Home',
        recipientName: input.recipientName,
        phone: input.phone,
        line1: input.line1,
        line2: input.line2 || null,
        subdistrict: input.subdistrict,
        district: input.district,
        province: input.province,
        postalCode: input.postalCode,
        isDefault: makeDefault,
      });
      await this.audit.log({ actor: user, action: 'customer.address_created', entityType: 'customer_address', entityId: id, summary: `${input.label || 'Address'} — ${input.district}, ${input.province}`, meta }, tx);
    });
    return this.listAddresses(user).then((rows) => rows.find((row) => row.id === id));
  }

  async updateAddress(user: AuthUser, id: string, input: Record<string, any>, meta: RequestMeta) {
    const [existing] = await this.db
      .select()
      .from(customerAddresses)
      .where(and(eq(customerAddresses.id, id), eq(customerAddresses.customerId, user.id)))
      .limit(1);
    if (!existing) throw new NotFoundException({ code: 'ADDRESS_NOT_FOUND', message: 'Address not found.' });
    await this.db.transaction(async (tx) => {
      if (input.isDefault === true) await tx.update(customerAddresses).set({ isDefault: false }).where(eq(customerAddresses.customerId, user.id));
      await tx
        .update(customerAddresses)
        .set({
          ...(input.label !== undefined ? { label: input.label } : {}),
          ...(input.recipientName !== undefined ? { recipientName: input.recipientName } : {}),
          ...(input.phone !== undefined ? { phone: input.phone } : {}),
          ...(input.line1 !== undefined ? { line1: input.line1 } : {}),
          ...(input.line2 !== undefined ? { line2: input.line2 || null } : {}),
          ...(input.subdistrict !== undefined ? { subdistrict: input.subdistrict } : {}),
          ...(input.district !== undefined ? { district: input.district } : {}),
          ...(input.province !== undefined ? { province: input.province } : {}),
          ...(input.postalCode !== undefined ? { postalCode: input.postalCode } : {}),
          ...(input.isDefault !== undefined ? { isDefault: input.isDefault } : {}),
        })
        .where(eq(customerAddresses.id, id));
      await this.audit.log({ actor: user, action: 'customer.address_updated', entityType: 'customer_address', entityId: id, summary: input.label ?? existing.label, meta }, tx);
    });
    return this.listAddresses(user).then((rows) => rows.find((row) => row.id === id));
  }

  async deleteAddress(user: AuthUser, id: string, meta: RequestMeta) {
    const [existing] = await this.db
      .select()
      .from(customerAddresses)
      .where(and(eq(customerAddresses.id, id), eq(customerAddresses.customerId, user.id)))
      .limit(1);
    if (!existing) throw new NotFoundException({ code: 'ADDRESS_NOT_FOUND', message: 'Address not found.' });
    await this.db.transaction(async (tx) => {
      await tx.delete(customerAddresses).where(eq(customerAddresses.id, id));
      if (existing.isDefault) {
        const [next] = await tx.select().from(customerAddresses).where(eq(customerAddresses.customerId, user.id)).orderBy(desc(customerAddresses.createdAt)).limit(1);
        if (next) await tx.update(customerAddresses).set({ isDefault: true }).where(eq(customerAddresses.id, next.id));
      }
      await this.audit.log({ actor: user, action: 'customer.address_deleted', entityType: 'customer_address', entityId: id, summary: existing.label, meta }, tx);
    });
    return { ok: true };
  }

  // ── Activity ─────────────────────────────────────────────────────────────
  async activity(user: AuthUser) {
    const rows = await this.db
      .select({ id: auditLogs.id, action: auditLogs.action, entityType: auditLogs.entityType, entityId: auditLogs.entityId, summary: auditLogs.summary, createdAt: auditLogs.createdAt })
      .from(auditLogs)
      .where(eq(auditLogs.actorId, user.id))
      .orderBy(desc(auditLogs.createdAt))
      .limit(50);
    return rows.map((row) => ({ ...row, createdAt: row.createdAt.toISOString() }));
  }

  // ── Admin ────────────────────────────────────────────────────────────────
  async listAdmin(actor: AuthUser, query: { page: number; limit: number; search?: string; status?: string }) {
    const conditions = [eq(users.businessId, actor.businessId), eq(users.role, 'CUSTOMER')];
    if (query.search) {
      const term = `%${query.search}%`;
      conditions.push(or(ilike(users.fullName, term), ilike(users.email, term), ilike(users.phone, term))!);
    }
    if (query.status === 'active') conditions.push(eq(users.isActive, true));
    if (query.status === 'inactive') conditions.push(eq(users.isActive, false));
    const where = and(...conditions);
    const orderCountSql = sql<number>`(select count(*)::int from ${orders} where ${orders.customerId} = ${users.id})`;
    const appointmentCountSql = sql<number>`(select count(*)::int from ${appointments} where ${appointments.customerId} = ${users.id})`;
    const spentSql = sql<string>`coalesce((select sum(${orders.total}) from ${orders} where ${orders.customerId} = ${users.id} and ${orders.status} in ('PAID','PROCESSING','READY_FOR_PICKUP','SHIPPED','COMPLETED')), 0)`;
    const [rows, countRows] = await Promise.all([
      this.db
        .select({
          id: users.id,
          email: users.email,
          fullName: users.fullName,
          phone: users.phone,
          isActive: users.isActive,
          createdAt: users.createdAt,
          lastLoginAt: users.lastLoginAt,
          tier: memberships.tier,
          pointsBalance: memberships.pointsBalance,
          lifetimePoints: memberships.lifetimePoints,
          orderCount: orderCountSql,
          appointmentCount: appointmentCountSql,
          totalSpent: spentSql,
        })
        .from(users)
        .leftJoin(memberships, eq(memberships.customerId, users.id))
        .where(where)
        .orderBy(desc(users.createdAt))
        .limit(query.limit)
        .offset((query.page - 1) * query.limit),
      this.db.select({ total: sql<number>`count(*)::int` }).from(users).where(where),
    ]);
    const total = Number(countRows[0]?.total ?? 0);
    return {
      items: rows.map((row) => ({
        ...row,
        tier: row.tier ?? 'MEMBER',
        pointsBalance: row.pointsBalance ?? 0,
        lifetimePoints: row.lifetimePoints ?? 0,
        orderCount: Number(row.orderCount),
        appointmentCount: Number(row.appointmentCount),
        totalSpent: row.totalSpent,
        totalSpentMinor: toMinor(String(row.totalSpent)),
        createdAt: row.createdAt.toISOString(),
        lastLoginAt: row.lastLoginAt ? row.lastLoginAt.toISOString() : null,
      })),
      page: query.page,
      limit: query.limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / query.limit)),
    };
  }

  async getAdminCustomer(actor: AuthUser, id: string) {
    const [row] = await this.db
      .select({ user: users, profile: customerProfiles, membership: memberships })
      .from(users)
      .leftJoin(customerProfiles, eq(customerProfiles.userId, users.id))
      .leftJoin(memberships, eq(memberships.customerId, users.id))
      .where(and(eq(users.id, id), eq(users.businessId, actor.businessId), eq(users.role, 'CUSTOMER')))
      .limit(1);
    if (!row) throw new NotFoundException({ code: 'CUSTOMER_NOT_FOUND', message: 'Customer not found.' });
    const [addresses, recentOrders, recentAppointments, recentPayments] = await Promise.all([
      this.db.select().from(customerAddresses).where(eq(customerAddresses.customerId, id)).orderBy(desc(customerAddresses.isDefault)),
      this.db
        .select({ id: orders.id, orderNumber: orders.orderNumber, status: orders.status, total: orders.total, createdAt: orders.createdAt, fulfillmentType: orders.fulfillmentType })
        .from(orders)
        .where(eq(orders.customerId, id))
        .orderBy(desc(orders.createdAt))
        .limit(10),
      this.db
        .select({ id: appointments.id, appointmentNumber: appointments.appointmentNumber, serviceName: appointments.serviceName, status: appointments.status, startAt: appointments.startAt, totalAmount: appointments.totalAmount })
        .from(appointments)
        .where(eq(appointments.customerId, id))
        .orderBy(desc(appointments.startAt))
        .limit(10),
      this.db
        .select({ id: payments.id, paymentNumber: payments.paymentNumber, status: payments.status, amount: payments.amount, method: payments.method, createdAt: payments.createdAt })
        .from(payments)
        .where(eq(payments.customerId, id))
        .orderBy(desc(payments.createdAt))
        .limit(10),
    ]);
    return {
      id: row.user.id,
      email: row.user.email,
      fullName: row.user.fullName,
      phone: row.user.phone,
      isActive: row.user.isActive,
      createdAt: row.user.createdAt.toISOString(),
      lastLoginAt: row.user.lastLoginAt ? row.user.lastLoginAt.toISOString() : null,
      dateOfBirth: row.profile?.dateOfBirth ?? null,
      marketingOptIn: row.profile?.marketingOptIn ?? false,
      notes: row.profile?.notes ?? null,
      tier: row.membership?.tier ?? 'MEMBER',
      pointsBalance: row.membership?.pointsBalance ?? 0,
      lifetimePoints: row.membership?.lifetimePoints ?? 0,
      addresses: addresses.map((address) => this.mapAddress(address)),
      orders: recentOrders.map((order) => ({ ...order, createdAt: order.createdAt.toISOString() })),
      appointments: recentAppointments.map((appt) => ({ ...appt, startAt: appt.startAt.toISOString() })),
      payments: recentPayments.map((payment) => ({ ...payment, createdAt: payment.createdAt.toISOString() })),
    };
  }

  async updateAdminCustomer(actor: AuthUser, id: string, input: Record<string, any>, meta: RequestMeta) {
    const [existing] = await this.db
      .select({ user: users, profile: customerProfiles })
      .from(users)
      .leftJoin(customerProfiles, eq(customerProfiles.userId, users.id))
      .where(and(eq(users.id, id), eq(users.businessId, actor.businessId), eq(users.role, 'CUSTOMER')))
      .limit(1);
    if (!existing) throw new NotFoundException({ code: 'CUSTOMER_NOT_FOUND', message: 'Customer not found.' });
    if (input.isActive === false && actor.id === id) throw new ForbiddenException({ code: 'FORBIDDEN', message: 'You cannot deactivate your own account.' });
    await this.db.transaction(async (tx) => {
      await tx
        .update(users)
        .set({
          ...(input.fullName !== undefined ? { fullName: input.fullName } : {}),
          ...(input.phone !== undefined ? { phone: input.phone || null } : {}),
          ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
        })
        .where(eq(users.id, id));
      if (input.notes !== undefined || input.marketingOptIn !== undefined) {
        await tx
      .insert(customerProfiles)
      .values({ id: randomUUID(), userId: id })
      .onConflictDoUpdate({ target: customerProfiles.userId, set: { updatedAt: new Date() } });
        await tx
          .update(customerProfiles)
          .set({
            ...(input.notes !== undefined ? { notes: input.notes || null } : {}),
            ...(input.marketingOptIn !== undefined ? { marketingOptIn: input.marketingOptIn } : {}),
          })
          .where(eq(customerProfiles.userId, id));
      }
      if (input.isActive === false) {
        await tx.update(refreshTokens).set({ revokedAt: new Date() }).where(and(eq(refreshTokens.userId, id), isNull(refreshTokens.revokedAt)));
      }
      await this.audit.log(
        { actor, action: 'customer.updated_by_admin', entityType: 'user', entityId: id, summary: `Updated customer ${existing.user.email}`, before: { isActive: existing.user.isActive, fullName: existing.user.fullName }, after: input, meta },
        tx,
      );
    });
    return this.getAdminCustomer(actor, id);
  }
}
