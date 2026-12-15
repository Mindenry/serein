import { BadRequestException, Inject, Injectable } from '@nestjs/common';
import { and, eq, gte, inArray, lt, sql } from 'drizzle-orm';
import { DateTime } from 'luxon';
import { BUSINESS_TIMEZONE, toMinor } from '@serein/shared';
import { DB } from '../../db/client';
import type { Database } from '../../db/client';
import {
  appointments,
  inventoryMovements,
  orderItems,
  orders,
  payments,
  productCategories,
  products,
  productVariants,
  refunds,
  staffProfiles,
  users,
} from '../../db/schema';
import type { AuthUser } from '../../common/types';
import { DashboardService, resolveRange, type DateRange } from './dashboard.service';

export const REPORT_TYPES = ['overview', 'revenue', 'products', 'services', 'staff', 'appointments', 'customers', 'inventory'] as const;
export type ReportType = (typeof REPORT_TYPES)[number];

type Row = Record<string, string | number>;

interface BuiltReport {
  result: {
    from: string;
    to: string;
    definition: string;
    cards: Array<{ label: string; value: string; hint?: string }>;
    tables: Array<{ title: string; columns: Array<{ key: string; label: string; align?: 'left' | 'right' }>; rows: Row[] }>;
  };
  primary: { title: string; columns: Array<{ key: string; label: string; align?: 'left' | 'right' }>; rows: Row[] };
}

const PAID_ORDER_STATUSES = ['PAID', 'PROCESSING', 'READY_FOR_PICKUP', 'SHIPPED', 'COMPLETED'] as const;
const CAPTURED_PAYMENT_STATUSES = ['APPROVED', 'PARTIALLY_REFUNDED', 'REFUNDED'] as const;
const TZ = BUSINESS_TIMEZONE;

const thb = (minor: number): string => `฿${(minor / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const pct = (num: number, den: number): string => (den > 0 ? `${((num / den) * 100).toFixed(1)}%` : '0.0%');
const dayKey = (date: Date): string => DateTime.fromJSDate(date).setZone(TZ).toISODate()!;

function dateSeries(range: DateRange): string[] {
  const result: string[] = [];
  let cursor = DateTime.fromISO(range.from, { zone: TZ });
  const end = DateTime.fromISO(range.to, { zone: TZ });
  while (cursor <= end && result.length < 400) {
    result.push(cursor.toISODate()!);
    cursor = cursor.plus({ days: 1 });
  }
  return result;
}

@Injectable()
export class ReportsService {
  constructor(
    @Inject(DB) private readonly db: Database,
    private readonly dashboard: DashboardService,
  ) {}

  async report(actor: AuthUser, type: string, from?: string, to?: string) {
    const reportType = this.parseType(type);
    const range = resolveRange(actor, from, to, 30);
    const built = await this.build(actor, reportType, range);
    return built.result;
  }

  async exportCsv(actor: AuthUser, type: string, from?: string, to?: string) {
    const reportType = this.parseType(type) === 'overview' ? 'revenue' : this.parseType(type);
    const range = resolveRange(actor, from, to, 30);
    const built = await this.build(actor, reportType, range);
    const table = built.primary;
    const escape = (value: string | number | undefined | null) => {
      const text = value === undefined || value === null ? '' : String(value);
      return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
    };
    const lines = [table.columns.map((column) => escape(column.label)).join(',')];
    for (const row of table.rows) lines.push(table.columns.map((column) => escape(row[column.key])).join(','));
    const filename = `serein-${reportType}-${range.from}-to-${range.to}.csv`;
    return { filename, csv: `\uFEFF${lines.join('\r\n')}\r\n` };
  }

  private parseType(type: string): ReportType {
    if (!(REPORT_TYPES as readonly string[]).includes(type)) {
      throw new BadRequestException({ code: 'INVALID_REPORT_TYPE', message: `Unknown report type "${type}".` });
    }
    return type as ReportType;
  }

  private async build(actor: AuthUser, type: ReportType, range: DateRange): Promise<BuiltReport> {
    switch (type) {
      case 'revenue':
        return this.buildRevenue(actor, range);
      case 'products':
        return this.buildProducts(actor, range);
      case 'services':
        return this.buildServices(actor, range);
      case 'staff':
        return this.buildStaff(actor, range);
      case 'appointments':
        return this.buildAppointments(actor, range);
      case 'customers':
        return this.buildCustomers(actor, range);
      case 'inventory':
        return this.buildInventory(actor, range);
      default:
        return this.buildOverview(actor, range);
    }
  }

  // ── Revenue ──────────────────────────────────────────────────────────────
  private async buildRevenue(actor: AuthUser, range: DateRange): Promise<BuiltReport> {
    const breakdown = await this.dashboard.revenueBreakdown(range.fromDate, range.toDate);
    const [paidRows, refundRows, mixRows] = await Promise.all([
      this.db
        .select({ amount: payments.amount, purpose: payments.purpose, paidAt: payments.paidAt })
        .from(payments)
        .where(and(eq(payments.businessId, actor.businessId), inArray(payments.status, [...CAPTURED_PAYMENT_STATUSES]), gte(payments.paidAt, range.fromDate), lt(payments.paidAt, range.toDate))),
      this.db
        .select({ amount: refunds.amount, purpose: payments.purpose, processedAt: refunds.processedAt })
        .from(refunds)
        .innerJoin(payments, eq(payments.id, refunds.paymentId))
        .where(and(eq(payments.businessId, actor.businessId), eq(refunds.status, 'COMPLETED'), gte(refunds.processedAt, range.fromDate), lt(refunds.processedAt, range.toDate))),
      this.db
        .select({
          method: payments.method,
          status: payments.status,
          count: sql<number>`count(*)::int`,
          amount: sql<string>`coalesce(sum(${payments.amount}), 0)`,
        })
        .from(payments)
        .where(and(eq(payments.businessId, actor.businessId), gte(payments.createdAt, range.fromDate), lt(payments.createdAt, range.toDate)))
        .groupBy(payments.method, payments.status),
    ]);
    const days = dateSeries(range).map((date) => ({ date, orderGrossMinor: 0, serviceGrossMinor: 0, refundsMinor: 0, payments: 0 }));
    const dayMap = new Map(days.map((day) => [day.date, day]));
    for (const row of paidRows) {
      const day = dayMap.get(dayKey(row.paidAt!));
      if (!day) continue;
      day.payments += 1;
      if (row.purpose === 'ORDER') day.orderGrossMinor += toMinor(row.amount);
      else day.serviceGrossMinor += toMinor(row.amount);
    }
    for (const row of refundRows) {
      const day = dayMap.get(dayKey(row.processedAt!));
      if (day) day.refundsMinor += toMinor(row.amount);
    }
    const dailyColumns = [
      { key: 'date', label: 'Date' },
      { key: 'orderGross', label: 'Order revenue', align: 'right' as const },
      { key: 'serviceGross', label: 'Service revenue', align: 'right' as const },
      { key: 'refunds', label: 'Refunds', align: 'right' as const },
      { key: 'net', label: 'Net revenue', align: 'right' as const },
      { key: 'payments', label: 'Payments', align: 'right' as const },
    ];
    const dailyRows = days.map((day) => ({
      date: day.date,
      orderGross: thb(day.orderGrossMinor),
      serviceGross: thb(day.serviceGrossMinor),
      refunds: thb(day.refundsMinor),
      net: thb(day.orderGrossMinor + day.serviceGrossMinor - day.refundsMinor),
      payments: day.payments,
    }));
    const mixColumns = [
      { key: 'method', label: 'Method' },
      { key: 'status', label: 'Status' },
      { key: 'count', label: 'Payments', align: 'right' as const },
      { key: 'amount', label: 'Amount', align: 'right' as const },
    ];
    const mixTableRows = mixRows
      .map((row) => ({ method: row.method.replaceAll('_', ' '), status: row.status, count: Number(row.count), amount: thb(toMinor(String(row.amount))) }))
      .sort((a, b) => a.method.localeCompare(b.method) || a.status.localeCompare(b.status));
    const cards = [
      { label: 'Net revenue', value: thb(breakdown.netMinor), hint: 'Captured payments minus completed refunds' },
      { label: 'Gross collected', value: thb(breakdown.grossMinor), hint: `${breakdown.paymentsCount} approved payments` },
      { label: 'Refunds', value: thb(breakdown.refundsMinor), hint: 'Completed refunds processed in range' },
      { label: 'Order revenue', value: thb(breakdown.orderNetMinor), hint: 'Net of order refunds' },
      { label: 'Service revenue', value: thb(breakdown.serviceNetMinor), hint: 'Deposits and service payments net of refunds' },
    ];
    const primary = { title: 'Daily revenue', columns: dailyColumns, rows: dailyRows };
    return {
      primary,
      result: {
        from: range.from,
        to: range.to,
        definition:
          'Revenue is recognised when a payment is approved (paidAt) and reduced when a refund is completed (processedAt), bucketed by Asia/Bangkok date. Pending, rejected and cancelled payments are excluded. Service revenue is cash collected online, not the full value of completed services.',
        cards,
        tables: [primary, { title: 'Payment mix (created in range)', columns: mixColumns, rows: mixTableRows }],
      },
    };
  }

  // ── Products ─────────────────────────────────────────────────────────────
  private async buildProducts(actor: AuthUser, range: DateRange): Promise<BuiltReport> {
    const itemRows = await this.db
      .select({
        orderId: orders.id,
        productId: orderItems.productId,
        productName: orderItems.productName,
        variantName: orderItems.variantName,
        sku: orderItems.sku,
        quantity: orderItems.quantity,
        lineTotal: orderItems.lineTotal,
      })
      .from(orderItems)
      .innerJoin(orders, eq(orders.id, orderItems.orderId))
      .where(
        and(
          eq(orders.businessId, actor.businessId),
          inArray(orders.status, [...PAID_ORDER_STATUSES]),
          gte(orders.createdAt, range.fromDate),
          lt(orders.createdAt, range.toDate),
        ),
      );
    const grouped = new Map<string, { productName: string; variantName: string; sku: string; units: number; revenueMinor: number }>();
    const orderIds = new Set<string>();
    for (const row of itemRows) {
      orderIds.add(row.orderId);
      const key = `${row.productId}:${row.sku}`;
      const entry = grouped.get(key) ?? { productName: row.productName, variantName: row.variantName, sku: row.sku, units: 0, revenueMinor: 0 };
      entry.units += row.quantity;
      entry.revenueMinor += toMinor(row.lineTotal);
      grouped.set(key, entry);
    }
    const sorted = [...grouped.values()].sort((a, b) => b.revenueMinor - a.revenueMinor);
    const totalUnits = sorted.reduce((sum, row) => sum + row.units, 0);
    const totalRevenue = sorted.reduce((sum, row) => sum + row.revenueMinor, 0);
    const columns = [
      { key: 'product', label: 'Product' },
      { key: 'variant', label: 'Variant' },
      { key: 'sku', label: 'SKU' },
      { key: 'units', label: 'Units sold', align: 'right' as const },
      { key: 'revenue', label: 'Product revenue', align: 'right' as const },
    ];
    const rows = sorted.map((row) => ({
      product: row.productName,
      variant: row.variantName,
      sku: row.sku,
      units: row.units,
      revenue: thb(row.revenueMinor),
    }));
    const primary = { title: 'Product sales', columns, rows };
    return {
      primary,
      result: {
        from: range.from,
        to: range.to,
        definition:
          'Product sales are item-level snapshots from paid, in-fulfilment or completed orders placed in the range. Pending-payment, cancelled and fully refunded orders are excluded. Totals use the order-item price snapshot, before shipping.',
        cards: [
          { label: 'Units sold', value: totalUnits.toLocaleString('en-US') },
          { label: 'Product revenue', value: thb(totalRevenue), hint: 'Before discounts and shipping' },
          { label: 'Paid orders', value: orderIds.size.toLocaleString('en-US'), hint: 'Orders contributing to sales' },
          { label: 'Average order value', value: orderIds.size ? thb(Math.round(totalRevenue / orderIds.size)) : thb(0) },
        ],
        tables: [primary],
      },
    };
  }

  // ── Services ─────────────────────────────────────────────────────────────
  private async buildServices(actor: AuthUser, range: DateRange): Promise<BuiltReport> {
    const rows = await this.db
      .select({
        serviceName: appointments.serviceName,
        status: appointments.status,
        totalAmount: appointments.totalAmount,
        paidAmount: appointments.paidAmount,
      })
      .from(appointments)
      .where(and(eq(appointments.businessId, actor.businessId), gte(appointments.startAt, range.fromDate), lt(appointments.startAt, range.toDate)));
    const grouped = new Map<string, { bookings: number; completed: number; cancelled: number; noShow: number; completedValueMinor: number; collectedMinor: number }>();
    for (const row of rows) {
      const entry = grouped.get(row.serviceName) ?? { bookings: 0, completed: 0, cancelled: 0, noShow: 0, completedValueMinor: 0, collectedMinor: 0 };
      entry.bookings += 1;
      entry.collectedMinor += toMinor(row.paidAmount);
      if (row.status === 'COMPLETED') {
        entry.completed += 1;
        entry.completedValueMinor += toMinor(row.totalAmount);
      }
      if (row.status === 'CANCELLED' || row.status === 'EXPIRED') entry.cancelled += 1;
      if (row.status === 'NO_SHOW') entry.noShow += 1;
      grouped.set(row.serviceName, entry);
    }
    const sorted = [...grouped.entries()].sort(([, a], [, b]) => b.completedValueMinor - a.completedValueMinor);
    const totalCompleted = [...grouped.values()].reduce((sum, row) => sum + row.completed, 0);
    const completedValue = [...grouped.values()].reduce((sum, row) => sum + row.completedValueMinor, 0);
    const collected = [...grouped.values()].reduce((sum, row) => sum + row.collectedMinor, 0);
    const columns = [
      { key: 'service', label: 'Service' },
      { key: 'bookings', label: 'Bookings', align: 'right' as const },
      { key: 'completed', label: 'Completed', align: 'right' as const },
      { key: 'cancelled', label: 'Cancelled / expired', align: 'right' as const },
      { key: 'noShow', label: 'No-shows', align: 'right' as const },
      { key: 'completedValue', label: 'Completed value', align: 'right' as const },
      { key: 'collected', label: 'Collected online', align: 'right' as const },
    ];
    const tableRows = sorted.map(([serviceName, entry]) => ({
      service: serviceName,
      bookings: entry.bookings,
      completed: entry.completed,
      cancelled: entry.cancelled,
      noShow: entry.noShow,
      completedValue: thb(entry.completedValueMinor),
      collected: thb(entry.collectedMinor),
    }));
    const primary = { title: 'Service performance', columns, rows: tableRows };
    return {
      primary,
      result: {
        from: range.from,
        to: range.to,
        definition:
          'Services are grouped by appointments starting in the range. Completed value is the service total of COMPLETED appointments (after coupon discounts). Collected online is the sum of approved deposit/balance payments linked to those appointments, regardless of appointment status.',
        cards: [
          { label: 'Completed services', value: totalCompleted.toLocaleString('en-US') },
          { label: 'Completed service value', value: thb(completedValue), hint: 'After service discounts' },
          { label: 'Collected online', value: thb(collected), hint: 'Deposits and online payments' },
          { label: 'Average completed value', value: totalCompleted ? thb(Math.round(completedValue / totalCompleted)) : thb(0) },
        ],
        tables: [primary],
      },
    };
  }

  // ── Staff ────────────────────────────────────────────────────────────────
  private async buildStaff(actor: AuthUser, range: DateRange): Promise<BuiltReport> {
    const staff = await this.db
      .select({ id: staffProfiles.id, name: staffProfiles.displayName, title: staffProfiles.title, isActive: staffProfiles.isActive })
      .from(staffProfiles)
      .where(eq(staffProfiles.businessId, actor.businessId));
    const rows = await this.db
      .select({
        staffId: appointments.staffId,
        status: appointments.status,
        customerId: appointments.customerId,
        durationMinutes: appointments.durationMinutes,
        totalAmount: appointments.totalAmount,
      })
      .from(appointments)
      .where(and(eq(appointments.businessId, actor.businessId), gte(appointments.startAt, range.fromDate), lt(appointments.startAt, range.toDate)));
    const stats = new Map<string, { completed: number; cancelled: number; noShow: number; valueMinor: number; minutes: number; clients: Set<string>; total: number }>();
    for (const member of staff) stats.set(member.id, { completed: 0, cancelled: 0, noShow: 0, valueMinor: 0, minutes: 0, clients: new Set(), total: 0 });
    for (const row of rows) {
      const entry = stats.get(row.staffId);
      if (!entry) continue;
      entry.total += 1;
      if (row.status === 'COMPLETED') {
        entry.completed += 1;
        entry.valueMinor += toMinor(row.totalAmount);
        entry.minutes += row.durationMinutes;
        entry.clients.add(row.customerId);
      }
      if (row.status === 'CANCELLED' || row.status === 'EXPIRED') entry.cancelled += 1;
      if (row.status === 'NO_SHOW') entry.noShow += 1;
    }
    const tableRows = staff
      .map((member) => ({ member, stat: stats.get(member.id)! }))
      .sort((a, b) => b.stat.valueMinor - a.stat.valueMinor)
      .map(({ member, stat }) => ({
        staff: member.name,
        title: member.title,
        appointments: stat.total,
        completed: stat.completed,
        uniqueClients: stat.clients.size,
        hours: (stat.minutes / 60).toFixed(1),
        noShows: stat.noShow,
        cancellations: stat.cancelled,
        completedValue: thb(stat.valueMinor),
        avgValue: stat.completed ? thb(Math.round(stat.valueMinor / stat.completed)) : thb(0),
      }));
    const columns = [
      { key: 'staff', label: 'Staff' },
      { key: 'title', label: 'Role' },
      { key: 'appointments', label: 'Appointments', align: 'right' as const },
      { key: 'completed', label: 'Completed', align: 'right' as const },
      { key: 'uniqueClients', label: 'Unique clients', align: 'right' as const },
      { key: 'hours', label: 'Service hours', align: 'right' as const },
      { key: 'noShows', label: 'No-shows', align: 'right' as const },
      { key: 'cancellations', label: 'Cancelled', align: 'right' as const },
      { key: 'completedValue', label: 'Completed value', align: 'right' as const },
      { key: 'avgValue', label: 'Avg / completed', align: 'right' as const },
    ];
    const primary = { title: 'Staff performance', columns, rows: tableRows };
    const totalValue = [...stats.values()].reduce((sum, row) => sum + row.valueMinor, 0);
    const totalCompleted = [...stats.values()].reduce((sum, row) => sum + row.completed, 0);
    return {
      primary,
      result: {
        from: range.from,
        to: range.to,
        definition:
          'Staff performance counts appointments starting in the range, assigned to each staff profile. Completed value is the sum of service totals for COMPLETED appointments; service hours count completed appointment durations only.',
        cards: [
          { label: 'Completed appointments', value: totalCompleted.toLocaleString('en-US') },
          { label: 'Completed service value', value: thb(totalValue) },
          { label: 'Top performer', value: tableRows[0]?.staff ?? '—', hint: tableRows[0] ? `${tableRows[0].completedValue} completed value` : undefined },
          { label: 'Active team members', value: String(staff.filter((member) => member.isActive).length) },
        ],
        tables: [primary],
      },
    };
  }

  // ── Appointments ─────────────────────────────────────────────────────────
  private async buildAppointments(actor: AuthUser, range: DateRange): Promise<BuiltReport> {
    const rows = await this.db
      .select({ status: appointments.status, startAt: appointments.startAt })
      .from(appointments)
      .where(and(eq(appointments.businessId, actor.businessId), gte(appointments.startAt, range.fromDate), lt(appointments.startAt, range.toDate)));
    const statuses = ['PENDING_PAYMENT', 'PENDING_CONFIRMATION', 'CONFIRMED', 'CHECKED_IN', 'IN_SERVICE', 'COMPLETED', 'CANCELLED', 'NO_SHOW', 'EXPIRED'];
    const statusCounts = new Map<string, number>(statuses.map((status) => [status, 0]));
    const days = dateSeries(range).map((date) => ({ date, total: 0, completed: 0, cancelled: 0, noShow: 0 }));
    const dayMap = new Map(days.map((day) => [day.date, day]));
    for (const row of rows) {
      statusCounts.set(row.status, (statusCounts.get(row.status) ?? 0) + 1);
      const day = dayMap.get(dayKey(row.startAt));
      if (day) {
        day.total += 1;
        if (row.status === 'COMPLETED') day.completed += 1;
        if (row.status === 'CANCELLED' || row.status === 'EXPIRED') day.cancelled += 1;
        if (row.status === 'NO_SHOW') day.noShow += 1;
      }
    }
    const total = rows.length;
    const cancelled = (statusCounts.get('CANCELLED') ?? 0) + (statusCounts.get('EXPIRED') ?? 0);
    const noShow = statusCounts.get('NO_SHOW') ?? 0;
    const dailyColumns = [
      { key: 'date', label: 'Date' },
      { key: 'total', label: 'Appointments', align: 'right' as const },
      { key: 'completed', label: 'Completed', align: 'right' as const },
      { key: 'cancelled', label: 'Cancelled / expired', align: 'right' as const },
      { key: 'noShow', label: 'No-shows', align: 'right' as const },
    ];
    const statusColumns = [
      { key: 'status', label: 'Status' },
      { key: 'count', label: 'Appointments', align: 'right' as const },
      { key: 'share', label: 'Share', align: 'right' as const },
    ];
    const daily = { title: 'Appointments by day', columns: dailyColumns, rows: days };
    const byStatus = {
      title: 'Appointments by status',
      columns: statusColumns,
      rows: statuses.map((status) => ({ status, count: statusCounts.get(status) ?? 0, share: pct(statusCounts.get(status) ?? 0, total) })),
    };
    return {
      primary: daily,
      result: {
        from: range.from,
        to: range.to,
        definition:
          'Appointment statistics count all appointments whose start time falls in the range, grouped by Asia/Bangkok calendar day. Cancellation rate includes cancelled and expired appointments; no-show rate counts NO_SHOW appointments.',
        cards: [
          { label: 'Appointments', value: total.toLocaleString('en-US') },
          { label: 'Completed', value: (statusCounts.get('COMPLETED') ?? 0).toLocaleString('en-US') },
          { label: 'Cancellation rate', value: pct(cancelled, total), hint: 'Cancelled + expired' },
          { label: 'No-show rate', value: pct(noShow, total) },
        ],
        tables: [daily, byStatus],
      },
    };
  }

  // ── Customers ────────────────────────────────────────────────────────────
  private async buildCustomers(actor: AuthUser, range: DateRange): Promise<BuiltReport> {
    const customers = await this.db
      .select({ id: users.id, fullName: users.fullName, email: users.email, createdAt: users.createdAt })
      .from(users)
      .where(and(eq(users.businessId, actor.businessId), eq(users.role, 'CUSTOMER')));
    const customerMap = new Map(customers.map((customer) => [customer.id, customer]));
    const newCustomers = customers.filter((customer) => customer.createdAt >= range.fromDate && customer.createdAt < range.toDate);

    const [orderRows, apptRows, paidRows, refundRows] = await Promise.all([
      this.db
        .select({ customerId: orders.customerId, id: orders.id, total: orders.total })
        .from(orders)
        .where(and(eq(orders.businessId, actor.businessId), gte(orders.createdAt, range.fromDate), lt(orders.createdAt, range.toDate), sql`${orders.status} NOT IN ('PENDING_PAYMENT','CANCELLED')`)),
      this.db
        .select({ customerId: appointments.customerId, id: appointments.id })
        .from(appointments)
        .where(and(eq(appointments.businessId, actor.businessId), gte(appointments.startAt, range.fromDate), lt(appointments.startAt, range.toDate), sql`${appointments.status} NOT IN ('CANCELLED','EXPIRED','NO_SHOW')`)),
      this.db
        .select({ customerId: payments.customerId, amount: payments.amount })
        .from(payments)
        .where(and(eq(payments.businessId, actor.businessId), inArray(payments.status, [...CAPTURED_PAYMENT_STATUSES]), gte(payments.paidAt, range.fromDate), lt(payments.paidAt, range.toDate))),
      this.db
        .select({ customerId: payments.customerId, amount: refunds.amount })
        .from(refunds)
        .innerJoin(payments, eq(payments.id, refunds.paymentId))
        .where(and(eq(payments.businessId, actor.businessId), eq(refunds.status, 'COMPLETED'), gte(refunds.processedAt, range.fromDate), lt(refunds.processedAt, range.toDate))),
    ]);

    const agg = new Map<string, { orders: number; appointments: number; spendMinor: number }>();
    const ensure = (id: string) => {
      let entry = agg.get(id);
      if (!entry) {
        entry = { orders: 0, appointments: 0, spendMinor: 0 };
        agg.set(id, entry);
      }
      return entry;
    };
    for (const row of orderRows) ensure(row.customerId).orders += 1;
    for (const row of apptRows) ensure(row.customerId).appointments += 1;
    for (const row of paidRows) ensure(row.customerId).spendMinor += toMinor(row.amount);
    for (const row of refundRows) ensure(row.customerId).spendMinor -= toMinor(row.amount);

    const purchasers = [...agg.values()].filter((entry) => entry.orders > 0);
    const repeat = purchasers.filter((entry) => entry.orders >= 2).length;
    const repeatRate = pct(repeat, purchasers.length);
    const top = [...agg.entries()]
      .sort(([, a], [, b]) => b.spendMinor - a.spendMinor)
      .slice(0, 20)
      .map(([customerId, entry]) => ({
        customer: customerMap.get(customerId)?.fullName ?? 'Unknown customer',
        email: customerMap.get(customerId)?.email ?? '—',
        orders: entry.orders,
        appointments: entry.appointments,
        spend: thb(entry.spendMinor),
      }));
    const columns = [
      { key: 'customer', label: 'Customer' },
      { key: 'email', label: 'Email' },
      { key: 'orders', label: 'Paid orders', align: 'right' as const },
      { key: 'appointments', label: 'Attended appointments', align: 'right' as const },
      { key: 'spend', label: 'Net spend', align: 'right' as const },
    ];
    const primary = { title: 'Top customers by net spend', columns, rows: top };
    return {
      primary,
      result: {
        from: range.from,
        to: range.to,
        definition:
          'New customers are accounts created in the range. Active customers have at least one paid order, attended appointment or captured payment in the range. Repeat purchase rate is the share of customers with a non-cancelled order in range who placed two or more. Net spend is approved payments minus completed refunds in the range.',
        cards: [
          { label: 'New customers', value: newCustomers.length.toLocaleString('en-US') },
          { label: 'Active customers', value: agg.size.toLocaleString('en-US') },
          { label: 'Repeat purchase rate', value: repeatRate, hint: `${repeat} of ${purchasers.length} ordering customers` },
          { label: 'Total customers', value: customers.length.toLocaleString('en-US') },
        ],
        tables: [primary],
      },
    };
  }

  // ── Inventory ────────────────────────────────────────────────────────────
  private async buildInventory(actor: AuthUser, range: DateRange): Promise<BuiltReport> {
    const variants = await this.db
      .select({
        productName: products.name,
        categoryName: productCategories.name,
        variantName: productVariants.name,
        sku: productVariants.sku,
        stockQuantity: productVariants.stockQuantity,
        reservedQuantity: productVariants.reservedQuantity,
        lowStockThreshold: productVariants.lowStockThreshold,
        costPrice: productVariants.costPrice,
        sellingPrice: productVariants.sellingPrice,
        isActive: productVariants.isActive,
      })
      .from(productVariants)
      .innerJoin(products, eq(products.id, productVariants.productId))
      .innerJoin(productCategories, eq(productCategories.id, products.categoryId))
      .where(eq(products.businessId, actor.businessId))
      .orderBy(products.name, productVariants.name);
    const movementRows = await this.db
      .select({
        type: inventoryMovements.type,
        quantity: sql<number>`coalesce(sum(${inventoryMovements.quantity}), 0)::int`,
        reservedDelta: sql<number>`coalesce(sum(${inventoryMovements.reservedDelta}), 0)::int`,
        count: sql<number>`count(*)::int`,
      })
      .from(inventoryMovements)
      .innerJoin(productVariants, eq(productVariants.id, inventoryMovements.variantId))
      .innerJoin(products, eq(products.id, productVariants.productId))
      .where(and(eq(products.businessId, actor.businessId), gte(inventoryMovements.createdAt, range.fromDate), lt(inventoryMovements.createdAt, range.toDate)))
      .groupBy(inventoryMovements.type);
    let unitsOnHand = 0;
    let stockValueMinor = 0;
    let retailValueMinor = 0;
    let lowStockCount = 0;
    const rows = variants.map((variant) => {
      const available = variant.stockQuantity - variant.reservedQuantity;
      const low = available <= variant.lowStockThreshold;
      unitsOnHand += variant.stockQuantity;
      stockValueMinor += toMinor(variant.costPrice) * variant.stockQuantity;
      retailValueMinor += toMinor(variant.sellingPrice) * variant.stockQuantity;
      if (low) lowStockCount += 1;
      return {
        product: variant.productName,
        category: variant.categoryName,
        variant: variant.variantName,
        sku: variant.sku,
        onHand: variant.stockQuantity,
        reserved: variant.reservedQuantity,
        available,
        threshold: variant.lowStockThreshold,
        cost: variant.costPrice,
        retail: variant.sellingPrice,
        stockValue: thb(toMinor(variant.costPrice) * variant.stockQuantity),
        status: !variant.isActive ? 'Inactive' : low ? 'Low stock' : 'Healthy',
      };
    });
    const columns = [
      { key: 'product', label: 'Product' },
      { key: 'variant', label: 'Variant' },
      { key: 'sku', label: 'SKU' },
      { key: 'onHand', label: 'On hand', align: 'right' as const },
      { key: 'reserved', label: 'Reserved', align: 'right' as const },
      { key: 'available', label: 'Available', align: 'right' as const },
      { key: 'threshold', label: 'Threshold', align: 'right' as const },
      { key: 'cost', label: 'Cost', align: 'right' as const },
      { key: 'retail', label: 'Retail', align: 'right' as const },
      { key: 'stockValue', label: 'Stock value', align: 'right' as const },
      { key: 'status', label: 'Status' },
    ];
    const movementColumns = [
      { key: 'type', label: 'Movement type' },
      { key: 'count', label: 'Movements', align: 'right' as const },
      { key: 'stockDelta', label: 'On-hand delta', align: 'right' as const },
      { key: 'reservedDelta', label: 'Reserved delta', align: 'right' as const },
    ];
    const movementTableRows = movementRows.map((row) => ({
      type: row.type,
      count: Number(row.count),
      stockDelta: Number(row.quantity),
      reservedDelta: Number(row.reservedDelta),
    }));
    const inventoryTable = { title: 'Inventory position (current)', columns, rows };
    return {
      primary: inventoryTable,
      result: {
        from: range.from,
        to: range.to,
        definition:
          'Inventory position is current at the time the report runs: on hand includes reserved units; available = on hand − reserved. Stock value uses cost price; retail value uses selling price. Movement totals cover movements recorded in the selected date range.',
        cards: [
          { label: 'Active SKUs', value: variants.filter((variant) => variant.isActive).length.toLocaleString('en-US') },
          { label: 'Units on hand', value: unitsOnHand.toLocaleString('en-US') },
          { label: 'Stock value at cost', value: thb(stockValueMinor) },
          { label: 'Retail value', value: thb(retailValueMinor) },
          { label: 'Low-stock SKUs', value: lowStockCount.toLocaleString('en-US') },
        ],
        tables: [inventoryTable, { title: 'Stock movements in range', columns: movementColumns, rows: movementTableRows }],
      },
    };
  }

  // ── Overview ─────────────────────────────────────────────────────────────
  private async buildOverview(actor: AuthUser, range: DateRange): Promise<BuiltReport> {
    const [revenue, products, services, appts, customers] = await Promise.all([
      this.buildRevenue(actor, range),
      this.buildProducts(actor, range),
      this.buildServices(actor, range),
      this.buildAppointments(actor, range),
      this.buildCustomers(actor, range),
    ]);
    const cards = [
      revenue.result.cards[0],
      revenue.result.cards[3],
      revenue.result.cards[4],
      services.result.cards[0],
      appts.result.cards[0],
      customers.result.cards[0],
    ];
    const topProducts = { ...products.primary, title: 'Top products', rows: products.primary.rows.slice(0, 5) };
    const topServices = { ...services.primary, title: 'Top services', rows: services.primary.rows.slice(0, 5) };
    const revenueTable = revenue.primary;
    const primary = { ...revenueTable, title: 'Daily revenue' };
    return {
      primary,
      result: {
        from: range.from,
        to: range.to,
        definition:
          'Business overview for the selected range. Revenue figures follow the revenue definition (captured payments net of completed refunds), and service/order counts come from live appointments and orders.',
        cards,
        tables: [topProducts, topServices, revenueTable, appts.result.tables[1]],
      },
    };
  }
}
