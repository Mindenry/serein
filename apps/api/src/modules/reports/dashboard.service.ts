import { BadRequestException, Inject, Injectable } from '@nestjs/common';
import { and, asc, desc, eq, gte, inArray, lt, sql } from 'drizzle-orm';
import { DateTime } from 'luxon';
import { BUSINESS_TIMEZONE, toMinor } from '@serein/shared';
import { DB } from '../../db/client';
import type { Database } from '../../db/client';
import {
  appointments,
  orderItems,
  orders,
  payments,
  productVariants,
  products,
  refunds,
  services,
  staffProfiles,
  users,
} from '../../db/schema';
import type { AuthUser } from '../../common/types';

const TZ = BUSINESS_TIMEZONE;
const CAPTURED = ['APPROVED', 'PARTIALLY_REFUNDED', 'REFUNDED'] as const;

export interface DateRange {
  from: string;
  to: string;
  fromDate: Date;
  toDate: Date;
}

export function resolveRange(actor: AuthUser, from?: string, to?: string, defaultDays = 14): DateRange {
  const today = DateTime.now().setZone(TZ).startOf('day');
  const toDt = to ? DateTime.fromISO(to, { zone: TZ }) : today;
  if (!toDt.isValid) throw new BadRequestException({ code: 'INVALID_DATE_RANGE', message: 'The "to" date is invalid.' });
  const defaultFrom = toDt.minus({ days: defaultDays - 1 });
  const fromDt = from ? DateTime.fromISO(from, { zone: TZ }) : defaultFrom;
  if (!fromDt.isValid) throw new BadRequestException({ code: 'INVALID_DATE_RANGE', message: 'The "from" date is invalid.' });
  if (fromDt > toDt) throw new BadRequestException({ code: 'INVALID_DATE_RANGE', message: 'The start date must be on or before the end date.' });
  if (toDt.diff(fromDt, 'days').days > 366) throw new BadRequestException({ code: 'DATE_RANGE_TOO_LARGE', message: 'Reports can span at most 366 days.' });
  void actor;
  return {
    from: fromDt.toISODate()!,
    to: toDt.toISODate()!,
    fromDate: fromDt.startOf('day').toUTC().toJSDate(),
    toDate: toDt.plus({ days: 1 }).startOf('day').toUTC().toJSDate(),
  };
}

function dateKey(date: Date): string {
  return DateTime.fromJSDate(date).setZone(TZ).toISODate()!;
}

export interface RevenueBreakdown {
  grossMinor: number;
  refundsMinor: number;
  netMinor: number;
  orderGrossMinor: number;
  serviceGrossMinor: number;
  orderRefundsMinor: number;
  serviceRefundsMinor: number;
  orderNetMinor: number;
  serviceNetMinor: number;
  paymentsCount: number;
}

@Injectable()
export class DashboardService {
  constructor(@Inject(DB) private readonly db: Database) {}

  /** Net revenue = captured payments approved in the range minus completed refunds processed in the range. */
  async revenueBreakdown(start: Date, end: Date): Promise<RevenueBreakdown> {
    const paidRows = await this.db
      .select({ amount: payments.amount, purpose: payments.purpose, method: payments.method })
      .from(payments)
      .where(and(inArray(payments.status, [...CAPTURED]), gte(payments.paidAt, start), lt(payments.paidAt, end)));
    const refundRows = await this.db
      .select({ amount: refunds.amount, purpose: payments.purpose })
      .from(refunds)
      .innerJoin(payments, eq(payments.id, refunds.paymentId))
      .where(and(eq(refunds.status, 'COMPLETED'), gte(refunds.processedAt, start), lt(refunds.processedAt, end)));
    let orderGrossMinor = 0;
    let serviceGrossMinor = 0;
    for (const row of paidRows) {
      if (row.purpose === 'ORDER') orderGrossMinor += toMinor(row.amount);
      else serviceGrossMinor += toMinor(row.amount);
    }
    let orderRefundsMinor = 0;
    let serviceRefundsMinor = 0;
    for (const row of refundRows) {
      if (row.purpose === 'ORDER') orderRefundsMinor += toMinor(row.amount);
      else serviceRefundsMinor += toMinor(row.amount);
    }
    return {
      grossMinor: orderGrossMinor + serviceGrossMinor,
      refundsMinor: orderRefundsMinor + serviceRefundsMinor,
      netMinor: orderGrossMinor + serviceGrossMinor - orderRefundsMinor - serviceRefundsMinor,
      orderGrossMinor,
      serviceGrossMinor,
      orderRefundsMinor,
      serviceRefundsMinor,
      orderNetMinor: orderGrossMinor - orderRefundsMinor,
      serviceNetMinor: serviceGrossMinor - serviceRefundsMinor,
      paymentsCount: paidRows.length,
    };
  }

  async overview(actor: AuthUser, from?: string, to?: string) {
    const range = resolveRange(actor, from, to, 14);
    const now = new Date();
    const today = DateTime.now().setZone(TZ).startOf('day');
    const todayStart = today.toUTC().toJSDate();
    const tomorrowStart = today.plus({ days: 1 }).toUTC().toJSDate();
    const monthStart = today.startOf('month').toUTC().toJSDate();

    const [todayRevenue, monthRevenue, rangeRevenue] = await Promise.all([
      this.revenueBreakdown(todayStart, tomorrowStart),
      this.revenueBreakdown(monthStart, tomorrowStart),
      this.revenueBreakdown(range.fromDate, range.toDate),
    ]);

    const businessCondition = [eq(payments.businessId, actor.businessId)];
    const [pendingRow] = await this.db
      .select({ count: sql<number>`count(*)::int`, sum: sql<string>`coalesce(sum(${payments.amount}), 0)` })
      .from(payments)
      .where(and(...businessCondition, eq(payments.status, 'SUBMITTED')));

    const apptConditions = [eq(appointments.businessId, actor.businessId)];
    const rangeAppointments = await this.db
      .select({ status: appointments.status, startAt: appointments.startAt })
      .from(appointments)
      .where(and(...apptConditions, gte(appointments.startAt, range.fromDate), lt(appointments.startAt, range.toDate)));
    const completedRange = rangeAppointments.filter((a) => a.status === 'COMPLETED').length;
    const cancelled = rangeAppointments.filter((a) => a.status === 'CANCELLED').length;
    const noShow = rangeAppointments.filter((a) => a.status === 'NO_SHOW').length;
    const denom = rangeAppointments.length;
    const cancellationRate = denom ? Math.round((cancelled / denom) * 1000) / 10 : 0;
    const noShowRate = denom ? Math.round((noShow / denom) * 1000) / 10 : 0;

    const [todayApptRows, upcomingRows, pendingApptRows] = await Promise.all([
      this.db
        .select({ count: sql<number>`count(*)::int` })
        .from(appointments)
        .where(
          and(
            ...apptConditions,
            gte(appointments.startAt, todayStart),
            lt(appointments.startAt, tomorrowStart),
            sql`${appointments.status} NOT IN ('CANCELLED','EXPIRED','NO_SHOW')`,
          ),
        ),
      this.db
        .select({ count: sql<number>`count(*)::int` })
        .from(appointments)
        .where(and(...apptConditions, gte(appointments.startAt, now), inArray(appointments.status, ['PENDING_PAYMENT', 'PENDING_CONFIRMATION', 'CONFIRMED']))),
      this.db
        .select({ count: sql<number>`count(*)::int` })
        .from(appointments)
        .where(and(...apptConditions, eq(appointments.status, 'PENDING_PAYMENT'))),
    ]);

    const orderConditions = [eq(orders.businessId, actor.businessId)];
    const countOrders = async (extra: ReturnType<typeof eq>[] | any[]) => {
      const [row] = await this.db.select({ count: sql<number>`count(*)::int` }).from(orders).where(and(...orderConditions, ...extra));
      return Number(row?.count ?? 0);
    };
    const [pendingOrders, toProcessOrders, todayOrders, rangeOrders] = await Promise.all([
      countOrders([eq(orders.status, 'PENDING_PAYMENT')]),
      countOrders([inArray(orders.status, ['PAID', 'PROCESSING'])]),
      countOrders([gte(orders.createdAt, todayStart), lt(orders.createdAt, tomorrowStart)]),
      countOrders([gte(orders.createdAt, range.fromDate), lt(orders.createdAt, range.toDate)]),
    ]);
    const orderCounts = { pendingPayment: pendingOrders, toProcess: toProcessOrders, today: todayOrders, range: rangeOrders };

    const lowStock = await this.db
      .select({
        variantId: productVariants.id,
        productName: products.name,
        variantName: productVariants.name,
        sku: productVariants.sku,
        available: sql<number>`(${productVariants.stockQuantity} - ${productVariants.reservedQuantity})`,
        threshold: productVariants.lowStockThreshold,
      })
      .from(productVariants)
      .innerJoin(products, eq(products.id, productVariants.productId))
      .where(
        and(
          eq(products.businessId, actor.businessId),
          eq(products.isActive, true),
          eq(productVariants.isActive, true),
          sql`(${productVariants.stockQuantity} - ${productVariants.reservedQuantity}) <= ${productVariants.lowStockThreshold}`,
        ),
      )
      .orderBy(asc(sql`(${productVariants.stockQuantity} - ${productVariants.reservedQuantity})`))
      .limit(8);

    const topProductRows = await this.db
      .select({
        productName: orderItems.productName,
        quantity: sql<number>`sum(${orderItems.quantity})::int`,
        revenue: sql<string>`sum(${orderItems.lineTotal})`,
      })
      .from(orderItems)
      .innerJoin(orders, eq(orders.id, orderItems.orderId))
      .where(
        and(
          eq(orders.businessId, actor.businessId),
          inArray(orders.status, ['PAID', 'PROCESSING', 'READY_FOR_PICKUP', 'SHIPPED', 'COMPLETED']),
          gte(orders.createdAt, range.fromDate),
          lt(orders.createdAt, range.toDate),
        ),
      )
      .groupBy(orderItems.productName)
      .orderBy(desc(sql`sum(${orderItems.quantity})::int`))
      .limit(5);

    const popularServiceRows = await this.db
      .select({
        serviceName: appointments.serviceName,
        bookings: sql<number>`count(*)::int`,
        revenue: sql<string>`coalesce(sum(case when ${appointments.status} = 'COMPLETED' then ${appointments.totalAmount} else 0 end), 0)`,
      })
      .from(appointments)
      .where(
        and(
          ...apptConditions,
          gte(appointments.startAt, range.fromDate),
          lt(appointments.startAt, range.toDate),
          sql`${appointments.status} NOT IN ('CANCELLED','EXPIRED','NO_SHOW')`,
        ),
      )
      .groupBy(appointments.serviceName)
      .orderBy(desc(sql`count(*)::int`))
      .limit(5);

    // Revenue trend, bucketed by Asia/Bangkok calendar day.
    const [trendPaid, trendRefunds] = await Promise.all([
      this.db
        .select({ amount: payments.amount, purpose: payments.purpose, paidAt: payments.paidAt })
        .from(payments)
        .where(and(eq(payments.businessId, actor.businessId), inArray(payments.status, [...CAPTURED]), gte(payments.paidAt, range.fromDate), lt(payments.paidAt, range.toDate))),
      this.db
        .select({ amount: refunds.amount, purpose: payments.purpose, processedAt: refunds.processedAt })
        .from(refunds)
        .innerJoin(payments, eq(payments.id, refunds.paymentId))
        .where(and(eq(payments.businessId, actor.businessId), eq(refunds.status, 'COMPLETED'), gte(refunds.processedAt, range.fromDate), lt(refunds.processedAt, range.toDate))),
    ]);
    const trendMap = new Map<string, { orderMinor: number; serviceMinor: number }>();
    let cursor = DateTime.fromISO(range.from, { zone: TZ });
    const last = DateTime.fromISO(range.to, { zone: TZ });
    while (cursor <= last) {
      trendMap.set(cursor.toISODate()!, { orderMinor: 0, serviceMinor: 0 });
      cursor = cursor.plus({ days: 1 });
    }
    for (const row of trendPaid) {
      const key = dateKey(row.paidAt!);
      const bucket = trendMap.get(key);
      if (!bucket) continue;
      if (row.purpose === 'ORDER') bucket.orderMinor += toMinor(row.amount);
      else bucket.serviceMinor += toMinor(row.amount);
    }
    for (const row of trendRefunds) {
      const key = dateKey(row.processedAt!);
      const bucket = trendMap.get(key);
      if (!bucket) continue;
      if (row.purpose === 'ORDER') bucket.orderMinor -= toMinor(row.amount);
      else bucket.serviceMinor -= toMinor(row.amount);
    }
    const revenueTrend = [...trendMap.entries()].map(([date, bucket]) => ({ date, ...bucket, totalMinor: bucket.orderMinor + bucket.serviceMinor }));

    const recentRows = await this.db
      .select({
        appointment: appointments,
        serviceImageUrl: services.imageUrl,
        staffName: staffProfiles.displayName,
        staffColor: staffProfiles.color,
        customerName: users.fullName,
      })
      .from(appointments)
      .innerJoin(services, eq(services.id, appointments.serviceId))
      .innerJoin(staffProfiles, eq(staffProfiles.id, appointments.staffId))
      .innerJoin(users, eq(users.id, appointments.customerId))
      .where(
        and(
          ...apptConditions,
          gte(appointments.startAt, todayStart),
          lt(appointments.startAt, tomorrowStart),
          sql`${appointments.status} NOT IN ('CANCELLED','EXPIRED')`,
        ),
      )
      .orderBy(asc(appointments.startAt))
      .limit(6);

    const pendingRows = await this.db
      .select({ payment: payments, customerName: users.fullName, customerEmail: users.email, orderNumber: orders.orderNumber, appointmentNumber: appointments.appointmentNumber })
      .from(payments)
      .innerJoin(users, eq(users.id, payments.customerId))
      .leftJoin(orders, eq(orders.id, payments.orderId))
      .leftJoin(appointments, eq(appointments.id, payments.appointmentId))
      .where(and(eq(payments.businessId, actor.businessId), eq(payments.status, 'SUBMITTED')))
      .orderBy(asc(payments.submittedAt))
      .limit(5);

    return {
      range: { from: range.from, to: range.to },
      revenue: {
        todayMinor: todayRevenue.netMinor,
        monthMinor: monthRevenue.netMinor,
        rangeMinor: rangeRevenue.netMinor,
        orderRevenueMinor: rangeRevenue.orderNetMinor,
        serviceRevenueMinor: rangeRevenue.serviceNetMinor,
        refundsMinor: rangeRevenue.refundsMinor,
        pendingPaymentsMinor: toMinor(String(pendingRow?.sum ?? '0')),
        pendingPaymentsCount: Number(pendingRow?.count ?? 0),
        grossMinor: rangeRevenue.grossMinor,
      },
      appointments: {
        today: Number(todayApptRows[0]?.count ?? 0),
        upcoming: Number(upcomingRows[0]?.count ?? 0),
        completedRange,
        cancellationRate,
        noShowRate,
        pendingPayment: Number(pendingApptRows[0]?.count ?? 0),
      },
      orders: {
        pendingPayment: Number(orderCounts?.pendingPayment ?? 0),
        toProcess: Number(orderCounts?.toProcess ?? 0),
        today: Number(orderCounts?.today ?? 0),
        range: Number(orderCounts?.range ?? 0),
      },
      lowStock: lowStock.map((row) => ({ ...row, available: Number(row.available) })),
      topProducts: topProductRows.map((row) => ({ productName: row.productName, quantity: Number(row.quantity), revenueMinor: toMinor(String(row.revenue)) })),
      popularServices: popularServiceRows.map((row) => ({ serviceName: row.serviceName, bookings: Number(row.bookings), revenueMinor: toMinor(String(row.revenue)) })),
      revenueTrend,
      recentAppointments: recentRows.map((row) => ({
        id: row.appointment.id,
        appointmentNumber: row.appointment.appointmentNumber,
        status: row.appointment.status,
        startAt: row.appointment.startAt.toISOString(),
        endAt: row.appointment.endAt.toISOString(),
        totalAmount: row.appointment.totalAmount,
        paidAmount: row.appointment.paidAmount,
        serviceId: row.appointment.serviceId,
        serviceName: row.appointment.serviceName,
        serviceImageUrl: row.serviceImageUrl,
        durationMinutes: row.appointment.durationMinutes,
        staffId: row.appointment.staffId,
        staffName: row.staffName,
        staffColor: row.staffColor,
        customerId: row.appointment.customerId,
        customerName: row.customerName,
        couponCode: row.appointment.couponCode,
        createdAt: row.appointment.createdAt.toISOString(),
      })),
      pendingPayments: pendingRows.map((row) => ({
        id: row.payment.id,
        paymentNumber: row.payment.paymentNumber,
        purpose: row.payment.purpose,
        method: row.payment.method,
        provider: row.payment.provider,
        status: row.payment.status,
        amount: row.payment.amount,
        amountMinor: toMinor(row.payment.amount),
        currency: row.payment.currency,
        reference: row.payment.reference,
        transferReference: row.payment.transferReference,
        createdAt: row.payment.createdAt.toISOString(),
        submittedAt: row.payment.submittedAt ? row.payment.submittedAt.toISOString() : null,
        customerName: row.customerName,
        customerEmail: row.customerEmail,
        orderNumber: row.orderNumber,
        appointmentNumber: row.appointmentNumber,
        sandbox: true,
      })),
    };
  }
}
