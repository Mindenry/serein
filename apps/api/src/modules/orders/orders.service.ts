import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { and, asc, desc, eq, gte, inArray, ilike, lte, or, sql } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { ORDER_STATUSES, ORDER_TRANSITIONS, toMinor, type OrderStatus } from '@serein/shared';
import { DB } from '../../db/client';
import type { Database } from '../../db/client';
import {
  businesses,
  couponRedemptions,
  customerAddresses,
  inventoryMovements,
  orderItems,
  orders,
  orderStatusHistory,
  payments,
  paymentAuditLogs,
  products,
  productVariants,
  rewardRedemptions,
  users,
  memberships,
} from '../../db/schema';
import type { AuthUser, RequestMeta } from '../../common/types';
import { makeBusinessNumber } from '../../common/ids';
import { AuditService } from '../audit/audit.service';
import { MembershipService } from '../membership/membership.service';
import { NotificationsService } from '../notifications/notifications.service';
import { PaymentsService } from '../payments/payments.service';
import { PromotionsService } from '../promotions/promotions.service';
import { SettingsService } from '../settings/settings.service';

const thb = (value: string | number): number => toMinor(Number(value).toFixed(2));

interface PricedLine {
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

@Injectable()
export class OrdersService {
  constructor(
    @Inject(DB) private readonly db: Database,
    private readonly settings: SettingsService,
    private readonly promotions: PromotionsService,
    private readonly payments: PaymentsService,
    private readonly membership: MembershipService,
    private readonly notifications: NotificationsService,
    private readonly audit: AuditService,
  ) {}

  // ── Quote ────────────────────────────────────────────────────────────────
  async quote(
    user: AuthUser | null,
    input: { items: Array<{ variantId: string; quantity: number }>; fulfillmentType: 'DELIVERY' | 'PICKUP'; couponCode?: string },
  ) {
    const [business] = await this.db.select({ id: businesses.id }).from(businesses).limit(1);
    if (!business) throw new NotFoundException({ code: 'BUSINESS_NOT_FOUND', message: 'Business is not configured.' });
    const lines = await this.priceLines(this.db, input.items, false);
    const subtotalMinor = lines.reduce((sum, line) => sum + line.lineTotalMinor, 0);
    const [shippingFee, freeThreshold] = await Promise.all([
      this.settings.getNumber(business.id, 'shippingFeeThb').then(thb),
      this.settings.getNumber(business.id, 'freeShippingThresholdThb').then(thb),
    ]);
    const shippingMinor =
      input.fulfillmentType === 'DELIVERY' && subtotalMinor > 0 && subtotalMinor < freeThreshold ? shippingFee : 0;
    let discountMinor = 0;
    let coupon: { code: string; name: string; discountMinor: number; message: string } | null = null;
    let couponError: string | null = null;
    if (input.couponCode) {
      const evaluation = await this.promotions.evaluate({
        code: input.couponCode,
        businessId: business.id,
        customerId: user?.role === 'CUSTOMER' ? user.id : null,
        scope: 'PRODUCT',
        lines: lines.map((line) => ({ targetId: line.productId, lineTotalMinor: line.lineTotalMinor })),
        subtotalMinor,
      });
      if (evaluation.ok) {
        discountMinor = Math.min(evaluation.discountMinor, subtotalMinor);
        coupon = { code: evaluation.coupon.code, name: evaluation.coupon.name, discountMinor, message: evaluation.message };
      } else {
        couponError = evaluation.error;
      }
    }
    return {
      lines: lines.map((line) => ({
        variantId: line.variantId,
        productId: line.productId,
        productName: line.productName,
        variantName: line.variantName,
        sku: line.sku,
        imageUrl: line.imageUrl,
        unitPriceMinor: line.unitPriceMinor,
        quantity: line.quantity,
        lineTotalMinor: line.lineTotalMinor,
        availableQuantity: line.availableQuantity,
        inStock: line.inStock,
      })),
      itemCount: lines.reduce((sum, line) => sum + line.quantity, 0),
      subtotalMinor,
      discountMinor,
      shippingMinor,
      totalMinor: subtotalMinor - discountMinor + shippingMinor,
      coupon,
      couponError,
      fulfillmentType: input.fulfillmentType,
      freeShippingThresholdMinor: freeThreshold,
    };
  }

  private async priceLines(
    client: any,
    items: Array<{ variantId: string; quantity: number }>,
    lock: boolean,
  ): Promise<PricedLine[]> {
    const merged = new Map<string, number>();
    for (const item of items) merged.set(item.variantId, (merged.get(item.variantId) ?? 0) + item.quantity);
    const variantIds = [...merged.keys()].sort();
    const variantQuery = client
      .select()
      .from(productVariants)
      .where(inArray(productVariants.id, variantIds))
      .orderBy(asc(productVariants.id));
    let variants: Array<typeof productVariants.$inferSelect>;
    if (lock) variants = await variantQuery.for('update');
    else variants = await variantQuery;
    if (variants.length !== variantIds.length) {
      throw new BadRequestException({ code: 'ITEM_UNAVAILABLE', message: 'One or more items in your bag are no longer available.' });
    }
    const productIds = [...new Set(variants.map((variant: typeof productVariants.$inferSelect) => variant.productId))];
    const productRows: Array<typeof products.$inferSelect> = await client
      .select()
      .from(products)
      .where(inArray(products.id, productIds));
    const productMap = new Map<string, typeof products.$inferSelect>();
    for (const product of productRows) productMap.set(product.id, product);

    const lines: PricedLine[] = [];
    for (const variant of variants as Array<typeof productVariants.$inferSelect>) {
      const product = productMap.get(variant.productId);
      if (!product || !product.isActive || !variant.isActive) {
        throw new BadRequestException({ code: 'ITEM_UNAVAILABLE', message: 'One or more items in your bag are no longer available.' });
      }
      const quantity = merged.get(variant.id)!;
      if (quantity > 50) throw new BadRequestException({ code: 'INVALID_QUANTITY', message: 'A maximum of 50 units per item is allowed.' });
      const unitPriceMinor = toMinor(variant.sellingPrice);
      const availableQuantity = variant.stockQuantity - variant.reservedQuantity;
      lines.push({
        variantId: variant.id,
        productId: product.id,
        productName: product.name,
        variantName: variant.name,
        sku: variant.sku,
        imageUrl: product.imageUrl,
        unitPriceMinor,
        quantity,
        lineTotalMinor: unitPriceMinor * quantity,
        availableQuantity: Math.max(0, availableQuantity),
        inStock: availableQuantity >= quantity,
      });
    }
    return lines;
  }

  // ── Order creation ───────────────────────────────────────────────────────
  async createOrder(
    user: AuthUser,
    input: {
      items: Array<{ variantId: string; quantity: number }>;
      fulfillmentType: 'DELIVERY' | 'PICKUP';
      couponCode?: string;
      addressId?: string;
      shippingAddress?: Record<string, string | undefined>;
      customerNote?: string;
      paymentMethod: 'PROMPTPAY_QR' | 'BANK_TRANSFER' | 'SANDBOX_CARD';
    },
    idempotencyKey: string,
    meta: RequestMeta,
  ) {
    if (!idempotencyKey || idempotencyKey.length < 8) {
      throw new BadRequestException({ code: 'IDEMPOTENCY_KEY_REQUIRED', message: 'An Idempotency-Key header (8+ characters) is required.' });
    }
    await this.membership.ensureMembership(user.id);
    let orderId = '';
    await this.db.transaction(async (tx) => {
      // Serialise order creation per customer. This makes retries idempotent
      // and guarantees inventory checks/reservations cannot interleave.
      await tx.select({ id: memberships.id }).from(memberships).where(eq(memberships.customerId, user.id)).for('update');
      const [existing] = await tx
        .select({ id: orders.id })
        .from(orders)
        .where(and(eq(orders.customerId, user.id), eq(orders.idempotencyKey, idempotencyKey)))
        .limit(1);
      if (existing) {
        orderId = existing.id;
        return;
      }
      const [customer] = await tx
        .select({ businessId: users.businessId, branchId: users.branchId, fullName: users.fullName, email: users.email })
        .from(users)
        .where(eq(users.id, user.id))
        .limit(1);
      if (!customer?.businessId || !customer.branchId) {
        throw new ConflictException({ code: 'CUSTOMER_NOT_READY', message: 'Your customer profile is not linked to a branch.' });
      }

      let shippingSnapshot: Record<string, string> | null = null;
      if (input.fulfillmentType === 'DELIVERY') {
        if (input.addressId) {
          const [address] = await tx
            .select()
            .from(customerAddresses)
            .where(and(eq(customerAddresses.id, input.addressId), eq(customerAddresses.customerId, user.id)))
            .limit(1);
          if (!address) throw new BadRequestException({ code: 'ADDRESS_NOT_FOUND', message: 'The selected delivery address was not found.' });
          shippingSnapshot = {
            recipientName: address.recipientName,
            phone: address.phone,
            line1: address.line1,
            ...(address.line2 ? { line2: address.line2 } : {}),
            subdistrict: address.subdistrict,
            district: address.district,
            province: address.province,
            postalCode: address.postalCode,
          };
        } else if (input.shippingAddress) {
          const addr = input.shippingAddress;
          shippingSnapshot = Object.fromEntries(Object.entries(addr).filter(([, value]) => Boolean(value))) as Record<string, string>;
        } else {
          throw new BadRequestException({ code: 'ADDRESS_REQUIRED', message: 'Choose a delivery address or switch to store pickup.' });
        }
      }

      const lines = await this.priceLines(tx, input.items, true);
      const unavailable = lines.filter((line) => !line.inStock);
      if (unavailable.length > 0) {
        throw new ConflictException({
          code: 'OUT_OF_STOCK',
          message: `Insufficient stock: ${unavailable.map((line) => `${line.productName} (${line.variantName})`).join(', ')}.`,
          details: unavailable.map((line) => ({ variantId: line.variantId, available: line.availableQuantity, requested: line.quantity })),
        });
      }
      const subtotalMinor = lines.reduce((sum, line) => sum + line.lineTotalMinor, 0);
      const [shippingFee, freeThreshold] = await Promise.all([
        this.settings.getNumber(customer.businessId, 'shippingFeeThb').then(thb),
        this.settings.getNumber(customer.businessId, 'freeShippingThresholdThb').then(thb),
      ]);
      const shippingMinor =
        input.fulfillmentType === 'DELIVERY' && subtotalMinor > 0 && subtotalMinor < freeThreshold ? shippingFee : 0;

      let discountMinor = 0;
      let couponId: string | null = null;
      let couponCode: string | null = null;
      if (input.couponCode) {
        const evaluation = await this.promotions.evaluate(
          {
            code: input.couponCode,
            businessId: customer.businessId,
            customerId: user.id,
            scope: 'PRODUCT',
            lines: lines.map((line) => ({ targetId: line.productId, lineTotalMinor: line.lineTotalMinor })),
            subtotalMinor,
          },
          tx,
          true,
        );
        if (!evaluation.ok) throw new BadRequestException({ code: evaluation.code, message: evaluation.error });
        discountMinor = Math.min(evaluation.discountMinor, subtotalMinor);
        couponId = evaluation.coupon.id;
        couponCode = evaluation.coupon.code;
      }
      const totalMinor = subtotalMinor - discountMinor + shippingMinor;
      const orderNumber = makeBusinessNumber('SO');
      orderId = randomUUID();
      const now = new Date();
      await tx.insert(orders).values({
        id: orderId,
        businessId: customer.businessId,
        branchId: customer.branchId,
        orderNumber,
        customerId: user.id,
        status: 'PENDING_PAYMENT',
        fulfillmentType: input.fulfillmentType,
        subtotal: minorToDecimal(subtotalMinor),
        discountTotal: minorToDecimal(discountMinor),
        shippingTotal: minorToDecimal(shippingMinor),
        total: minorToDecimal(totalMinor),
        couponId,
        couponCode,
        shippingAddress: shippingSnapshot,
        customerNote: input.customerNote || null,
        idempotencyKey,
        placedAt: now,
      });
      await tx.insert(orderItems).values(
        lines.map((line) => ({
          id: randomUUID(),
          orderId,
          productId: line.productId,
          variantId: line.variantId,
          productName: line.productName,
          variantName: line.variantName,
          sku: line.sku,
          imageUrl: line.imageUrl,
          unitPrice: minorToDecimal(line.unitPriceMinor),
          quantity: line.quantity,
          lineTotal: minorToDecimal(line.lineTotalMinor),
        })),
      );
      for (const line of lines) {
        const [variant] = await tx.select().from(productVariants).where(eq(productVariants.id, line.variantId)).for('update');
        if (!variant) throw new ConflictException({ code: 'ITEM_UNAVAILABLE', message: 'An item disappeared while placing the order.' });
        const reservedAfter = variant.reservedQuantity + line.quantity;
        await tx.update(productVariants).set({ reservedQuantity: reservedAfter }).where(eq(productVariants.id, variant.id));
        await tx.insert(inventoryMovements).values({
          id: randomUUID(),
          variantId: variant.id,
          type: 'RESERVED',
          quantity: 0,
          reservedDelta: line.quantity,
          stockBefore: variant.stockQuantity,
          stockAfter: variant.stockQuantity,
          reservedBefore: variant.reservedQuantity,
          reservedAfter,
          referenceType: 'ORDER',
          referenceId: orderId,
          note: `Reserved for order ${orderNumber}`,
          createdBy: user.id,
        });
      }
      if (couponId) {
        await tx.insert(couponRedemptions).values({
          id: randomUUID(),
          couponId,
          customerId: user.id,
          orderId,
          discountAmount: minorToDecimal(discountMinor),
        });
        await tx
          .update(rewardRedemptions)
          .set({ status: 'USED' })
          .where(and(eq(rewardRedemptions.couponId, couponId), eq(rewardRedemptions.status, 'ACTIVE')));
      }
      await tx.insert(orderStatusHistory).values({
        id: randomUUID(),
        orderId,
        fromStatus: null,
        toStatus: 'PENDING_PAYMENT',
        note: 'Order placed',
        changedBy: user.id,
      });

      if (totalMinor > 0) {
        await this.payments.createPayment(tx, {
          orderId,
          customerId: user.id,
          amountMinor: totalMinor,
          method: input.paymentMethod,
          purpose: 'ORDER',
          businessId: customer.businessId,
          branchId: customer.branchId,
          description: `Order ${orderNumber}`,
        });
      } else {
        // Fully discounted order: nothing to pay, confirm immediately and commit stock.
        await tx.update(orders).set({ status: 'PAID', paidAt: now }).where(eq(orders.id, orderId));
        await tx.insert(orderStatusHistory).values({
          id: randomUUID(),
          orderId,
          fromStatus: 'PENDING_PAYMENT',
          toStatus: 'PAID',
          note: 'Zero-total order confirmed automatically',
          changedBy: user.id,
        });
        await this.commitReservedStock(tx, { id: orderId, orderNumber, items: lines, actorId: user.id });
      }
      await this.notifications.create(
        {
          userId: user.id,
          type: 'ORDER_PLACED',
          title: 'Order received',
          message: `Order ${orderNumber} has been placed. ${totalMinor > 0 ? 'Submit your payment slip to start processing.' : 'No payment was required.'}`,
          link: `/account/orders/${orderId}`,
        },
        tx,
      );
      await this.audit.log(
        {
          actor: user,
          action: 'order.placed',
          entityType: 'order',
          entityId: orderId,
          summary: `${orderNumber}: ${lines.length} line(s), total ฿${minorToDecimal(totalMinor)}`,
          after: { orderNumber, total: minorToDecimal(totalMinor), couponCode, fulfillmentType: input.fulfillmentType },
          meta,
        },
        tx,
      );
    });
    return this.getCustomerOrder(user, orderId);
  }

  private async commitReservedStock(
    tx: any,
    order: { id: string; orderNumber: string; items: Array<{ variantId: string; quantity: number }>; actorId: string },
  ) {
    const qtyByVariant = new Map<string, number>();
    for (const item of order.items) qtyByVariant.set(item.variantId, (qtyByVariant.get(item.variantId) ?? 0) + item.quantity);
    for (const [variantId, qty] of [...qtyByVariant.entries()].sort(([a], [b]) => a.localeCompare(b))) {
      const [variant] = await tx.select().from(productVariants).where(eq(productVariants.id, variantId)).for('update');
      if (!variant) throw new ConflictException({ code: 'VARIANT_MISSING', message: 'A product variant no longer exists.' });
      if (variant.reservedQuantity < qty) throw new ConflictException({ code: 'INVENTORY_RESERVATION_MISSING', message: `Reserved stock for ${variant.sku} is inconsistent.` });
      const stockAfter = variant.stockQuantity - qty;
      const reservedAfter = variant.reservedQuantity - qty;
      if (stockAfter < 0) throw new ConflictException({ code: 'NEGATIVE_STOCK', message: `Stock for ${variant.sku} would become negative.` });
      await tx.update(productVariants).set({ stockQuantity: stockAfter, reservedQuantity: reservedAfter }).where(eq(productVariants.id, variantId));
      await tx.insert(inventoryMovements).values({
        id: randomUUID(),
        variantId,
        type: 'SALE_OUT',
        quantity: -qty,
        reservedDelta: -qty,
        stockBefore: variant.stockQuantity,
        stockAfter,
        reservedBefore: variant.reservedQuantity,
        reservedAfter,
        referenceType: 'ORDER',
        referenceId: order.id,
        note: `Order ${order.orderNumber} confirmed`,
        createdBy: order.actorId,
      });
    }
  }

  // ── Reads ────────────────────────────────────────────────────────────────
  async listMine(user: AuthUser, query: { page: number; limit: number; search?: string; status?: string }) {
    const conditions = [eq(orders.customerId, user.id)];
    if (query.status) conditions.push(sql`${orders.status} = ${query.status}`);
    if (query.search) conditions.push(ilike(orders.orderNumber, `%${query.search}%`));
    return this.paginatedList(and(...conditions), query.page, query.limit);
  }

  async getCustomerOrder(user: AuthUser, id: string) {
    const [order] = await this.db.select().from(orders).where(eq(orders.id, id)).limit(1);
    if (!order) throw new NotFoundException({ code: 'ORDER_NOT_FOUND', message: 'Order not found.' });
    if (order.customerId !== user.id) throw new ForbiddenException({ code: 'FORBIDDEN', message: 'You cannot access this order.' });
    return this.buildDetail(order, user.id === order.customerId ? { includeContact: false } : {});
  }

  async listAdmin(
    actor: AuthUser,
    query: { page: number; limit: number; search?: string; status?: string; fulfillmentType?: string; from?: string; to?: string },
  ) {
    const conditions = [eq(orders.businessId, actor.businessId)];
    if (query.status) conditions.push(sql`${orders.status} = ${query.status}`);
    if (query.fulfillmentType) conditions.push(sql`${orders.fulfillmentType} = ${query.fulfillmentType}`);
    if (query.from) conditions.push(gte(orders.createdAt, new Date(`${query.from}T00:00:00+07:00`)));
    if (query.to) conditions.push(lte(orders.createdAt, new Date(`${query.to}T23:59:59.999+07:00`)));
    if (query.search) {
      const term = `%${query.search}%`;
      conditions.push(or(ilike(orders.orderNumber, term), ilike(users.fullName, term), ilike(users.email, term))!);
    }
    return this.paginatedList(and(...conditions), query.page, query.limit, true);
  }

  private async paginatedList(where: any, page: number, limit: number, withCustomer = false) {
    const itemCountSql = sql<number>`(select coalesce(sum(${orderItems.quantity})::int, 0) from ${orderItems} where ${orderItems.orderId} = ${orders.id})`;
    const base = this.db
      .select({
        order: orders,
        customerName: users.fullName,
        customerEmail: users.email,
        itemCount: itemCountSql,
      })
      .from(orders)
      .innerJoin(users, eq(users.id, orders.customerId));
    const countBase = this.db.select({ total: sql<number>`count(*)::int` }).from(orders).innerJoin(users, eq(users.id, orders.customerId));
    const [rows, countRows] = await Promise.all([
      base.where(where).orderBy(desc(orders.createdAt)).limit(limit).offset((page - 1) * limit),
      countBase.where(where),
    ]);
    const total = Number(countRows[0]?.total ?? 0);
    return {
      items: rows.map(({ order, customerName, customerEmail, itemCount }) => ({
        ...this.mapSummary(order),
        itemCount: Number(itemCount),
        ...(withCustomer ? { customerName, customerEmail } : {}),
      })),
      page,
      limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    };
  }

  private mapSummary(order: typeof orders.$inferSelect) {
    return {
      id: order.id,
      orderNumber: order.orderNumber,
      status: order.status,
      fulfillmentType: order.fulfillmentType,
      subtotal: order.subtotal,
      discountTotal: order.discountTotal,
      shippingTotal: order.shippingTotal,
      total: order.total,
      totalMinor: toMinor(order.total),
      couponCode: order.couponCode,
      createdAt: order.createdAt.toISOString(),
      paidAt: order.paidAt ? order.paidAt.toISOString() : null,
      completedAt: order.completedAt ? order.completedAt.toISOString() : null,
    };
  }

  async getAdminOrder(actor: AuthUser, id: string) {
    const [order] = await this.db.select().from(orders).where(and(eq(orders.id, id), eq(orders.businessId, actor.businessId))).limit(1);
    if (!order) throw new NotFoundException({ code: 'ORDER_NOT_FOUND', message: 'Order not found.' });
    return this.buildDetail(order, { includeContact: true });
  }

  private async buildDetail(order: typeof orders.$inferSelect, options: { includeContact?: boolean } = {}) {
    const [items, history, paymentList, customerRows] = await Promise.all([
      this.db.select().from(orderItems).where(eq(orderItems.orderId, order.id)),
      this.db.select().from(orderStatusHistory).where(eq(orderStatusHistory.orderId, order.id)).orderBy(asc(orderStatusHistory.createdAt)),
      this.payments.listForOrder(order.id, true),
      this.db.select({ fullName: users.fullName, email: users.email, phone: users.phone }).from(users).where(eq(users.id, order.customerId)).limit(1),
    ]);
    const customer = customerRows[0];
    return {
      ...this.mapSummary(order),
      ...(options.includeContact && customer ? { customerName: customer.fullName, customerEmail: customer.email, customerPhone: customer.phone } : {}),
      items: items.map((item) => ({ ...item })),
      shippingAddress: order.shippingAddress ?? null,
      customerNote: order.customerNote,
      cancelReason: order.cancelReason,
      payments: paymentList,
      history: history.map((entry) => ({
        id: entry.id,
        fromStatus: entry.fromStatus as OrderStatus | null,
        toStatus: entry.toStatus as OrderStatus,
        note: entry.note,
        changedBy: entry.changedBy,
        createdAt: entry.createdAt.toISOString(),
      })),
      canCancel: order.status === 'PENDING_PAYMENT',
      pointsAwardedAt: order.pointsAwardedAt ? order.pointsAwardedAt.toISOString() : null,
    };
  }

  // ── Admin processing ─────────────────────────────────────────────────────
  async advanceStatus(actor: AuthUser, id: string, target: string, note: string | undefined, meta: RequestMeta) {
    if (!(ORDER_STATUSES as readonly string[]).includes(target)) {
      throw new BadRequestException({ code: 'INVALID_STATUS', message: `Unknown order status "${target}".` });
    }
    const next = target as OrderStatus;
    await this.db.transaction(async (tx) => {
      const rows = await tx.select().from(orders).where(and(eq(orders.id, id), eq(orders.businessId, actor.businessId))).for('update');
      const order = rows[0];
      if (!order) throw new NotFoundException({ code: 'ORDER_NOT_FOUND', message: 'Order not found.' });
      if (next === 'PAID') throw new BadRequestException({ code: 'USE_PAYMENT_APPROVAL', message: 'Orders become PAID only when a submitted payment is approved.' });
      if (next === 'CANCELLED') throw new BadRequestException({ code: 'USE_CANCEL_ENDPOINT', message: 'Use the cancel action to cancel an unpaid order.' });
      if (next === 'REFUNDED') throw new BadRequestException({ code: 'USE_REFUND_ENDPOINT', message: 'Refund the approved payment from the Payments module.' });
      if (!ORDER_TRANSITIONS[order.status].includes(next)) {
        throw new ConflictException({ code: 'INVALID_ORDER_TRANSITION', message: `Cannot move order from ${order.status} to ${next}.` });
      }
      if (next === 'READY_FOR_PICKUP' && order.fulfillmentType !== 'PICKUP') {
        throw new ConflictException({ code: 'INVALID_FULFILLMENT_TRANSITION', message: 'Only pickup orders can be marked ready for pickup.' });
      }
      if (next === 'SHIPPED' && order.fulfillmentType !== 'DELIVERY') {
        throw new ConflictException({ code: 'INVALID_FULFILLMENT_TRANSITION', message: 'Only delivery orders can be shipped.' });
      }
      if (next === 'COMPLETED' && !['READY_FOR_PICKUP', 'SHIPPED'].includes(order.status)) {
        throw new ConflictException({ code: 'INVALID_ORDER_TRANSITION', message: 'Order must be ready for pickup or shipped before completion.' });
      }
      const now = new Date();
      let points = 0;
      await tx
        .update(orders)
        .set({
          status: next,
          ...(next === 'COMPLETED' ? { completedAt: now } : {}),
        })
        .where(eq(orders.id, id));
      await tx.insert(orderStatusHistory).values({
        id: randomUUID(),
        orderId: id,
        fromStatus: order.status,
        toStatus: next,
        note: note || null,
        changedBy: actor.id,
      });
      if (next === 'COMPLETED') {
        points = await this.membership.awardOrderPoints(tx, {
          orderId: id,
          customerId: order.customerId,
          totalMinor: toMinor(order.total),
          businessId: order.businessId,
          actor,
          meta,
        });
        await tx.update(orders).set({ pointsAwardedAt: new Date() }).where(eq(orders.id, id));
        await this.notifications.create(
          {
            userId: order.customerId,
            type: 'ORDER_COMPLETED',
            title: 'Order completed',
            message: `Order ${order.orderNumber} is complete.${points > 0 ? ` You earned ${points} membership points.` : ''}`,
            link: `/account/orders/${order.id}`,
          },
          tx,
        );
      } else {
        const labels: Record<string, string> = {
          PROCESSING: 'is being prepared',
          READY_FOR_PICKUP: 'is ready for pickup',
          SHIPPED: 'has been shipped',
        };
        await this.notifications.create(
          {
            userId: order.customerId,
            type: 'ORDER_STATUS',
            title: `Order ${next.replaceAll('_', ' ').toLowerCase()}`,
            message: `Order ${order.orderNumber} ${labels[next] ?? 'was updated'}.`,
            link: `/account/orders/${order.id}`,
          },
          tx,
        );
      }
      await this.audit.log(
        {
          actor,
          action: 'order.status_updated',
          entityType: 'order',
          entityId: id,
          summary: `${order.orderNumber}: ${order.status} → ${next}${points > 0 ? ` (+${points} points)` : ''}`,
          before: { status: order.status },
          after: { status: next, note: note ?? null },
          meta,
        },
        tx,
      );
    });
    return this.getAdminOrder(actor, id);
  }

  async cancelOrder(actor: AuthUser, id: string, reason: string | undefined, meta: RequestMeta) {
    const isCustomer = actor.role === 'CUSTOMER';
    await this.db.transaction(async (tx) => {
      const conditions = [eq(orders.id, id)];
      if (isCustomer) conditions.push(eq(orders.customerId, actor.id));
      else conditions.push(eq(orders.businessId, actor.businessId));
      const lockedRows = await tx.select().from(orders).where(and(...conditions)).for('update');
      const order = lockedRows[0];
      if (!order) throw new NotFoundException({ code: 'ORDER_NOT_FOUND', message: 'Order not found.' });
      if (order.status !== 'PENDING_PAYMENT') {
        throw new ConflictException({
          code: 'ORDER_NOT_CANCELLABLE',
          message: order.status === 'PAID' || order.status === 'PROCESSING' || order.status === 'READY_FOR_PICKUP' || order.status === 'SHIPPED'
            ? 'Paid orders cannot be cancelled directly. Refund the approved payment from the Payments module.'
            : `Order in status ${order.status} cannot be cancelled.`,
        });
      }
      const now = new Date();
      const items = await tx.select().from(orderItems).where(eq(orderItems.orderId, id));
      const byVariant = new Map<string, number>();
      for (const item of items) byVariant.set(item.variantId, (byVariant.get(item.variantId) ?? 0) + item.quantity);
      for (const [variantId, qty] of [...byVariant.entries()].sort(([a], [b]) => a.localeCompare(b))) {
        const [variant] = await tx.select().from(productVariants).where(eq(productVariants.id, variantId)).for('update');
        if (!variant) throw new ConflictException({ code: 'VARIANT_MISSING', message: 'A product variant in this order no longer exists.' });
        if (variant.reservedQuantity < qty) throw new ConflictException({ code: 'INVENTORY_RESERVATION_MISSING', message: `Reserved stock for ${variant.sku} is inconsistent.` });
        const reservedAfter = variant.reservedQuantity - qty;
        await tx.update(productVariants).set({ reservedQuantity: reservedAfter }).where(eq(productVariants.id, variantId));
        await tx.insert(inventoryMovements).values({
          id: randomUUID(),
          variantId,
          type: 'RELEASED',
          quantity: 0,
          reservedDelta: -qty,
          stockBefore: variant.stockQuantity,
          stockAfter: variant.stockQuantity,
          reservedBefore: variant.reservedQuantity,
          reservedAfter,
          referenceType: 'ORDER',
          referenceId: id,
          note: `Reservation released — order ${order.orderNumber} cancelled`,
          createdBy: actor.id,
        });
      }
      // Invalidate any payment that has not been approved.
      const openPayments = await tx.select().from(payments).where(and(eq(payments.orderId, id), inArray(payments.status, ['PENDING', 'SUBMITTED'])));
      for (const payment of openPayments) {
        await tx
          .update(payments)
          .set({ status: 'REJECTED', reviewedBy: actor.id, reviewedAt: now, rejectionReason: 'Order cancelled before payment approval' })
          .where(eq(payments.id, payment.id));
        await tx.insert(paymentAuditLogs).values({
          id: randomUUID(),
          paymentId: payment.id,
          action: 'REJECTED',
          fromStatus: payment.status,
          toStatus: 'REJECTED',
          actorId: actor.id,
          metadata: { reason: 'Order cancelled' },
        });
      }
      if (order.couponId) {
        await tx.delete(couponRedemptions).where(eq(couponRedemptions.orderId, id));
        await tx
          .update(rewardRedemptions)
          .set({ status: 'ACTIVE' })
          .where(and(eq(rewardRedemptions.couponId, order.couponId), eq(rewardRedemptions.status, 'USED')));
      }
      await tx
        .update(orders)
        .set({ status: 'CANCELLED', cancelledAt: now, cancelReason: reason || (isCustomer ? 'Cancelled by customer' : 'Cancelled by staff') })
        .where(eq(orders.id, id));
      await tx.insert(orderStatusHistory).values({
        id: randomUUID(),
        orderId: id,
        fromStatus: 'PENDING_PAYMENT',
        toStatus: 'CANCELLED',
        note: reason || (isCustomer ? 'Cancelled by customer' : 'Cancelled by staff'),
        changedBy: actor.id,
      });
      await this.notifications.create(
        {
          userId: order.customerId,
          type: 'ORDER_CANCELLED',
          title: 'Order cancelled',
          message: `Order ${order.orderNumber} was cancelled and reserved stock has been released.`,
          link: `/account/orders/${order.id}`,
        },
        tx,
      );
      await this.audit.log(
        {
          actor,
          action: 'order.cancelled',
          entityType: 'order',
          entityId: id,
          summary: `${order.orderNumber}: cancelled — ${reason || 'no reason supplied'}`,
          before: { status: 'PENDING_PAYMENT' },
          after: { status: 'CANCELLED' },
          meta,
        },
        tx,
      );
    });
    return isCustomer ? this.getCustomerOrder(actor, id) : this.getAdminOrder(actor, id);
  }
}

function minorToDecimal(minor: number): string {
  return (minor / 100).toFixed(2);
}
