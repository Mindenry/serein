import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  PayloadTooLargeException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { and, desc, eq, like, ne, or, sql } from 'drizzle-orm';
import { mkdir, unlink, writeFile } from 'node:fs/promises';
import { join, resolve, sep } from 'node:path';
import { randomUUID } from 'node:crypto';
import * as QRCode from 'qrcode';
import { fromMinor, toMinor, type PaymentMethod, type PaymentPurpose, type PaymentStatus } from '@serein/shared';
import { DB } from '../../db/client';
import type { Database } from '../../db/client';
import {
  appointments,
  appointmentStatusHistory,
  inventoryMovements,
  orderItems,
  orders,
  orderStatusHistory,
  paymentAuditLogs,
  payments,
  productVariants,
  refunds,
  staffProfiles,
  users,
} from '../../db/schema';
import type { AuthUser, RequestMeta } from '../../common/types';
import { makeBusinessNumber } from '../../common/ids';
import { validateSlipBuffer } from '../../common/file-validation';
import { AuditService } from '../audit/audit.service';
import { MembershipService } from '../membership/membership.service';
import { NotificationsService } from '../notifications/notifications.service';
import { SettingsService } from '../settings/settings.service';
import { PAYMENT_PROVIDER, type PaymentProvider } from './payment.provider';

interface CreatePaymentInput {
  orderId?: string | null;
  appointmentId?: string | null;
  customerId: string;
  amountMinor: number;
  method: PaymentMethod;
  purpose: PaymentPurpose;
  businessId: string;
  branchId: string;
  description: string;
}

@Injectable()
export class PaymentsService {
  private readonly logger = new Logger(PaymentsService.name);
  private readonly uploadRoot: string;
  private readonly maxUploadBytes: number;

  constructor(
    @Inject(DB) private readonly db: Database,
    private readonly config: ConfigService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
    private readonly membership: MembershipService,
    private readonly settings: SettingsService,
    @Inject(PAYMENT_PROVIDER) private readonly provider: PaymentProvider,
  ) {
    this.uploadRoot = resolve(process.cwd(), this.config.get<string>('UPLOAD_DIR') ?? 'uploads');
    this.maxUploadBytes = Number(this.config.get<string>('MAX_UPLOAD_BYTES') ?? 5_242_880);
  }

  // ── Creation (called inside order/booking transactions) ─────────────────
  async createPayment(client: any, input: CreatePaymentInput) {
    if (input.amountMinor <= 0) throw new BadRequestException({ code: 'INVALID_AMOUNT', message: 'Payment amount must be positive.' });
    const paymentId = randomUUID();
    const paymentNumber = makeBusinessNumber('PAY');
    const reference = makeBusinessNumber('REF');
    const intent = await this.provider.createIntent({
      paymentId,
      paymentNumber,
      reference,
      amountMinor: input.amountMinor,
      method: input.method,
      purpose: input.purpose,
      description: input.description,
    });
    const row = {
      id: paymentId,
      businessId: input.businessId,
      branchId: input.branchId,
      paymentNumber,
      customerId: input.customerId,
      orderId: input.orderId ?? null,
      appointmentId: input.appointmentId ?? null,
      purpose: input.purpose,
      method: input.method,
      provider: intent.provider,
      status: 'PENDING' as PaymentStatus,
      amount: fromMinor(input.amountMinor),
      currency: 'THB',
      reference,
      transferReference: null,
      qrPayload: intent.qrPayload,
      slipFile: null,
      slipMime: null,
      slipOriginalName: null,
      customerNote: null,
      submittedAt: null,
      reviewedBy: null,
      reviewedAt: null,
      rejectionReason: null,
      paidAt: null,
    };
    await client.insert(payments).values(row);
    await client.insert(paymentAuditLogs).values({
      id: randomUUID(),
      paymentId,
      action: 'CREATED',
      fromStatus: null,
      toStatus: 'PENDING',
      actorId: input.customerId,
      metadata: { method: input.method, amount: row.amount, sandbox: true, reference },
    });
    return row;
  }

  // ── Customer access ──────────────────────────────────────────────────────
  async listMine(user: AuthUser) {
    const rows = await this.db
      .select({
        payment: payments,
        orderNumber: orders.orderNumber,
        appointmentNumber: appointments.appointmentNumber,
        refundedMinor: sql<number>`coalesce((select sum(${refunds.amount}) from ${refunds} where ${refunds.paymentId} = ${payments.id} and ${refunds.status} = 'COMPLETED'), 0)`,
      })
      .from(payments)
      .leftJoin(orders, eq(orders.id, payments.orderId))
      .leftJoin(appointments, eq(appointments.id, payments.appointmentId))
      .where(eq(payments.customerId, user.id))
      .orderBy(desc(payments.createdAt));
    return Promise.all(rows.map((row) => this.mapPayment(row.payment, row, false)));
  }

  async getMine(user: AuthUser, id: string) {
    const row = await this.loadDetailRow(id);
    if (!row) throw new NotFoundException({ code: 'PAYMENT_NOT_FOUND', message: 'Payment not found.' });
    if (row.payment.customerId !== user.id) throw new ForbiddenException({ code: 'FORBIDDEN', message: 'You cannot access this payment.' });
    return this.mapDetail(row, true);
  }

  async submitSlip(
    user: AuthUser,
    id: string,
    input: { transferReference?: string; note?: string },
    file: Express.Multer.File | undefined,
    meta: RequestMeta,
  ) {
    const [payment] = await this.db.select().from(payments).where(eq(payments.id, id)).limit(1);
    if (!payment) throw new NotFoundException({ code: 'PAYMENT_NOT_FOUND', message: 'Payment not found.' });
    if (payment.customerId !== user.id) throw new ForbiddenException({ code: 'FORBIDDEN', message: 'You cannot access this payment.' });
    if (payment.status !== 'PENDING' && payment.status !== 'REJECTED') {
      throw new ConflictException({ code: 'INVALID_PAYMENT_STATE', message: `A payment in status ${payment.status} cannot accept a new slip.` });
    }
    if (payment.orderId) await this.assertOrderPayable(payment.orderId);
    if (payment.appointmentId) await this.assertAppointmentPayable(payment.appointmentId);

    const needsSlip = payment.method !== 'SANDBOX_CARD';
    let upload: { relativePath: string; absolutePath: string; mime: string; originalName: string } | null = null;
    if (file) {
      if (file.size > this.maxUploadBytes) {
        throw new PayloadTooLargeException({ code: 'FILE_TOO_LARGE', message: `Slip files must be ${Math.floor(this.maxUploadBytes / 1024 / 1024)} MB or smaller.` });
      }
      const validated = validateSlipBuffer(file.buffer);
      if (!validated) {
        throw new BadRequestException({ code: 'INVALID_FILE_TYPE', message: 'Only PNG, JPEG, WebP or PDF payment slips are accepted.' });
      }
      const dir = join(this.uploadRoot, 'payments');
      await mkdir(dir, { recursive: true });
      const filename = `${payment.id}-${randomUUID()}.${validated.extension}`;
      const absolutePath = join(dir, filename);
      await writeFile(absolutePath, file.buffer);
      upload = {
        relativePath: `payments/${filename}`,
        absolutePath,
        mime: validated.mime,
        originalName: Buffer.from(file.originalname, 'latin1').toString('utf8').slice(0, 200) || `slip.${validated.extension}`,
      };
    } else if (needsSlip) {
      throw new BadRequestException({ code: 'SLIP_REQUIRED', message: 'Upload a payment slip image or PDF for this payment method.' });
    }

    const transferReference = input.transferReference?.trim() || null;
    if (needsSlip && (!transferReference || transferReference.length < 4)) {
      throw new BadRequestException({ code: 'TRANSFER_REFERENCE_REQUIRED', message: 'Enter the transfer or slip reference (at least 4 characters).' });
    }

    try {
      await this.db.transaction(async (tx) => {
        const lockedRows = await tx.select().from(payments).where(eq(payments.id, id)).for('update');
        const current = lockedRows[0];
        if (!current) throw new NotFoundException({ code: 'PAYMENT_NOT_FOUND', message: 'Payment not found.' });
        if (current.status !== 'PENDING' && current.status !== 'REJECTED') {
          throw new ConflictException({ code: 'INVALID_PAYMENT_STATE', message: `A payment in status ${current.status} cannot accept a new slip.` });
        }
        if (current.orderId) await this.assertOrderPayable(current.orderId, tx);
        if (current.appointmentId) await this.assertAppointmentPayable(current.appointmentId, tx);
        if (transferReference) {
          const [duplicate] = await tx
            .select({ id: payments.id, paymentNumber: payments.paymentNumber })
            .from(payments)
            .where(and(eq(payments.transferReference, transferReference), ne(payments.id, id)))
            .limit(1);
          if (duplicate) {
            throw new ConflictException({
              code: 'DUPLICATE_TRANSFER_REFERENCE',
              message: 'That transfer reference has already been submitted for another payment.',
            });
          }
        }
        await tx
          .update(payments)
          .set({
            status: 'SUBMITTED',
            transferReference,
            customerNote: input.note || null,
            submittedAt: new Date(),
            rejectionReason: null,
            reviewedBy: null,
            reviewedAt: null,
            ...(upload ? { slipFile: upload.relativePath, slipMime: upload.mime, slipOriginalName: upload.originalName } : {}),
          })
          .where(eq(payments.id, id));
        await tx.insert(paymentAuditLogs).values({
          id: randomUUID(),
          paymentId: id,
          action: 'SUBMITTED',
          fromStatus: current.status,
          toStatus: 'SUBMITTED',
          actorId: user.id,
          metadata: { transferReference, hasSlip: Boolean(upload), slipMime: upload?.mime ?? null },
        });
        await this.audit.log(
          {
            actor: user,
            action: 'payment.slip_submitted',
            entityType: 'payment',
            entityId: id,
            summary: `${current.paymentNumber}: slip submitted (${current.method})`,
            meta,
          },
          tx,
        );
        await this.notifications.create(
          {
            userId: user.id,
            type: 'PAYMENT_SUBMITTED',
            title: 'Payment submitted for review',
            message: `We received your slip for ${current.paymentNumber}. A staff member will verify it shortly.`,
            link: current.orderId ? `/account/orders/${current.orderId}` : `/account/appointments/${current.appointmentId}`,
          },
          tx,
        );
      });
    } catch (error) {
      // Do not leave an orphaned file when the transaction fails.
      if (upload) {
        await unlink(upload.absolutePath).catch((cleanupError) => {
          this.logger.warn(`Could not remove orphaned upload ${upload.absolutePath}: ${(cleanupError as Error).message}`);
        });
      }
      throw error;
    }
    return this.getMine(user, id);
  }

  async getSlipFile(user: AuthUser, id: string): Promise<{ path: string; mime: string; filename: string }> {
    const [payment] = await this.db.select().from(payments).where(eq(payments.id, id)).limit(1);
    if (!payment) throw new NotFoundException({ code: 'PAYMENT_NOT_FOUND', message: 'Payment not found.' });
    const isOwner = payment.customerId === user.id;
    const isStaff = ['SUPER_ADMIN', 'OWNER', 'MANAGER', 'RECEPTIONIST'].includes(user.role);
    if (!isOwner && !isStaff) throw new ForbiddenException({ code: 'FORBIDDEN', message: 'You cannot access this slip.' });
    if (!payment.slipFile) throw new NotFoundException({ code: 'SLIP_NOT_FOUND', message: 'No slip has been uploaded for this payment.' });
    const absolute = resolve(this.uploadRoot, payment.slipFile);
    if (!absolute.startsWith(this.uploadRoot + sep)) {
      throw new ForbiddenException({ code: 'FORBIDDEN', message: 'Invalid slip path.' });
    }
    return { path: absolute, mime: payment.slipMime ?? 'application/octet-stream', filename: payment.slipOriginalName ?? 'slip' };
  }

  // ── Staff review ─────────────────────────────────────────────────────────
  async approve(actor: AuthUser, id: string, meta: RequestMeta) {
    await this.db.transaction(async (tx) => {
      const locked = await tx.select().from(payments).where(and(eq(payments.id, id), eq(payments.businessId, actor.businessId))).for('update');
      const payment = locked[0];
      if (!payment) throw new NotFoundException({ code: 'PAYMENT_NOT_FOUND', message: 'Payment not found.' });
      if (payment.status !== 'SUBMITTED') {
        throw new ConflictException({ code: 'INVALID_PAYMENT_STATE', message: `Only submitted payments can be approved (current status: ${payment.status}).` });
      }
      if (!payment.submittedAt) {
        throw new ConflictException({ code: 'INVALID_PAYMENT_STATE', message: 'Payment has no submission timestamp and cannot be approved.' });
      }
      const now = new Date();
      await tx
        .update(payments)
        .set({ status: 'APPROVED', reviewedBy: actor.id, reviewedAt: now, paidAt: now, rejectionReason: null })
        .where(eq(payments.id, id));
      await tx.insert(paymentAuditLogs).values({
        id: randomUUID(),
        paymentId: id,
        action: 'APPROVED',
        fromStatus: 'SUBMITTED',
        toStatus: 'APPROVED',
        actorId: actor.id,
        metadata: { sandbox: true, note: 'Approved after staff review of submitted slip/reference' },
      });

      if (payment.orderId) {
        await this.applyOrderPayment(tx, payment, actor);
      } else if (payment.appointmentId) {
        await this.applyAppointmentPayment(tx, payment, actor);
      } else {
        throw new ConflictException({ code: 'PAYMENT_ORPHANED', message: 'Payment is not linked to an order or appointment.' });
      }

      await this.audit.log(
        {
          actor,
          action: 'payment.approved',
          entityType: 'payment',
          entityId: id,
          summary: `${payment.paymentNumber}: approved ฿${payment.amount} (${payment.provider} sandbox)`,
          after: { status: 'APPROVED', amount: payment.amount, orderId: payment.orderId, appointmentId: payment.appointmentId },
          meta,
        },
        tx,
      );
    });
    return this.getAdminDetail(actor, id);
  }

  async reject(actor: AuthUser, id: string, reason: string, meta: RequestMeta) {
    await this.db.transaction(async (tx) => {
      const locked = await tx.select().from(payments).where(and(eq(payments.id, id), eq(payments.businessId, actor.businessId))).for('update');
      const payment = locked[0];
      if (!payment) throw new NotFoundException({ code: 'PAYMENT_NOT_FOUND', message: 'Payment not found.' });
      if (payment.status !== 'SUBMITTED') {
        throw new ConflictException({ code: 'INVALID_PAYMENT_STATE', message: `Only submitted payments can be rejected (current status: ${payment.status}).` });
      }
      const now = new Date();
      await tx
        .update(payments)
        .set({ status: 'REJECTED', reviewedBy: actor.id, reviewedAt: now, rejectionReason: reason })
        .where(eq(payments.id, id));
      await tx.insert(paymentAuditLogs).values({
        id: randomUUID(),
        paymentId: id,
        action: 'REJECTED',
        fromStatus: 'SUBMITTED',
        toStatus: 'REJECTED',
        actorId: actor.id,
        metadata: { reason },
      });
      if (payment.appointmentId) {
        // Give the customer a fresh window to upload a corrected slip.
        const windowMinutes = await this.settings.getNumber(payment.businessId, 'appointmentPaymentWindowMinutes');
        await tx
          .update(appointments)
          .set({ paymentDueAt: new Date(now.getTime() + windowMinutes * 60_000) })
          .where(and(eq(appointments.id, payment.appointmentId), eq(appointments.status, 'PENDING_PAYMENT')));
      }
      await this.notifications.create(
        {
          userId: payment.customerId,
          type: 'PAYMENT_REJECTED',
          title: 'Payment slip needs attention',
          message: `Your payment ${payment.paymentNumber} was rejected: ${reason}. Upload a corrected slip to try again.`,
          link: payment.orderId ? `/account/orders/${payment.orderId}` : `/account/appointments/${payment.appointmentId}`,
        },
        tx,
      );
      await this.audit.log(
        { actor, action: 'payment.rejected', entityType: 'payment', entityId: id, summary: `${payment.paymentNumber}: rejected — ${reason}`, meta },
        tx,
      );
    });
    return this.getAdminDetail(actor, id);
  }

  async refund(actor: AuthUser, id: string, input: { amount?: string; reason: string }, meta: RequestMeta) {
    await this.db.transaction(async (tx) => {
      const locked = await tx.select().from(payments).where(and(eq(payments.id, id), eq(payments.businessId, actor.businessId))).for('update');
      const payment = locked[0];
      if (!payment) throw new NotFoundException({ code: 'PAYMENT_NOT_FOUND', message: 'Payment not found.' });
      if (payment.status !== 'APPROVED' && payment.status !== 'PARTIALLY_REFUNDED') {
        throw new ConflictException({ code: 'INVALID_PAYMENT_STATE', message: `Only approved payments can be refunded (current status: ${payment.status}).` });
      }
      const totalMinor = toMinor(payment.amount);
      const [sumRow] = await tx
        .select({ refunded: sql<string>`coalesce(sum(${refunds.amount}), 0)` })
        .from(refunds)
        .where(and(eq(refunds.paymentId, id), eq(refunds.status, 'COMPLETED')));
      const alreadyMinor = toMinor(String(sumRow?.refunded ?? '0'));
      const remaining = totalMinor - alreadyMinor;
      const amountMinor = input.amount !== undefined && input.amount !== '' ? toMinor(input.amount) : remaining;
      if (amountMinor <= 0 || amountMinor > remaining) {
        throw new BadRequestException({
          code: 'INVALID_REFUND_AMOUNT',
          message: `Refund must be greater than zero and no more than the refundable balance of ฿${fromMinor(remaining)}.`,
        });
      }
      const now = new Date();
      const fullyRefunded = alreadyMinor + amountMinor === totalMinor;
      const refundId = randomUUID();
      await tx.insert(refunds).values({
        id: refundId,
        paymentId: id,
        orderId: payment.orderId,
        appointmentId: payment.appointmentId,
        amount: fromMinor(amountMinor),
        reason: input.reason,
        status: 'COMPLETED',
        requestedBy: actor.id,
        processedBy: actor.id,
        processedAt: now,
      });
      await tx
        .update(payments)
        .set({ status: fullyRefunded ? 'REFUNDED' : 'PARTIALLY_REFUNDED' })
        .where(eq(payments.id, id));
      await tx.insert(paymentAuditLogs).values({
        id: randomUUID(),
        paymentId: id,
        action: fullyRefunded ? 'REFUNDED' : 'PARTIALLY_REFUNDED',
        fromStatus: payment.status,
        toStatus: fullyRefunded ? 'REFUNDED' : 'PARTIALLY_REFUNDED',
        actorId: actor.id,
        metadata: { refundId, amount: fromMinor(amountMinor), reason: input.reason, sandbox: true },
      });

      if (payment.orderId) {
        const orderRows = await tx.select().from(orders).where(eq(orders.id, payment.orderId)).for('update');
        const order = orderRows[0];
        if (order && fullyRefunded && order.status !== 'REFUNDED') {
          await tx.update(orders).set({ status: 'REFUNDED', cancelledAt: now, cancelReason: `Refunded: ${input.reason}` }).where(eq(orders.id, order.id));
          await tx.insert(orderStatusHistory).values({
            id: randomUUID(),
            orderId: order.id,
            fromStatus: order.status,
            toStatus: 'REFUNDED',
            note: `Full refund processed (${fromMinor(amountMinor)}): ${input.reason}`,
            changedBy: actor.id,
          });
          if (order.pointsAwardedAt) {
            await this.membership.reverseOrderPoints(tx, order.id, order.customerId, actor, meta, `Points reversed for refunded order ${order.orderNumber}`);
          }
        }
      }
      if (payment.appointmentId) {
        const apptRows = await tx.select().from(appointments).where(eq(appointments.id, payment.appointmentId)).for('update');
        const appt = apptRows[0];
        if (appt) {
          const cancellable: string[] = ['PENDING_PAYMENT', 'PENDING_CONFIRMATION', 'CONFIRMED', 'CHECKED_IN'];
          // Only a full refund cancels the appointment; a partial refund just reduces the paid amount.
          const shouldCancel = fullyRefunded && cancellable.includes(appt.status);
          const nowPaid = Math.max(0, toMinor(appt.paidAmount) - amountMinor);
          await tx
            .update(appointments)
            .set({
              paidAmount: fromMinor(nowPaid),
              ...(shouldCancel ? { status: 'CANCELLED' as const, cancelledAt: now, cancelReason: `Refunded: ${input.reason}` } : {}),
            })
            .where(eq(appointments.id, appt.id));
          if (shouldCancel) {
            await tx.insert(appointmentStatusHistory).values({
              id: randomUUID(),
              appointmentId: appt.id,
              fromStatus: appt.status,
              toStatus: 'CANCELLED',
              note: `Payment refunded (${fromMinor(amountMinor)}): ${input.reason}`,
              changedBy: actor.id,
            });
          }
        }
      }
      await this.notifications.create(
        {
          userId: payment.customerId,
          type: 'PAYMENT_REFUNDED',
          title: fullyRefunded ? 'Payment refunded' : 'Partial refund processed',
          message: `A sandbox refund of ฿${fromMinor(amountMinor)} was recorded for ${payment.paymentNumber}. ${fullyRefunded ? 'The full payment has been refunded.' : 'The remaining paid amount is still active.'}`,
          link: payment.orderId ? `/account/orders/${payment.orderId}` : `/account/appointments/${payment.appointmentId}`,
        },
        tx,
      );
      await this.audit.log(
        {
          actor,
          action: 'payment.refunded',
          entityType: 'payment',
          entityId: id,
          summary: `${payment.paymentNumber}: sandbox refund ฿${fromMinor(amountMinor)} — ${input.reason}`,
          after: { refundId, amount: fromMinor(amountMinor), fullyRefunded },
          meta,
        },
        tx,
      );
    });
    return this.getAdminDetail(actor, id);
  }

  async listAdmin(
    actor: AuthUser,
    query: { page: number; limit: number; search?: string; status?: string; method?: string; purpose?: string },
  ) {
    const conditions = [eq(payments.businessId, actor.businessId)];
    if (query.status) conditions.push(sql`${payments.status} = ${query.status}`);
    if (query.method) conditions.push(sql`${payments.method} = ${query.method}`);
    if (query.purpose) conditions.push(sql`${payments.purpose} = ${query.purpose}`);
    if (query.search) {
      const term = `%${query.search}%`;
      conditions.push(
        or(
          like(payments.paymentNumber, term),
          like(payments.reference, term),
          like(payments.transferReference, term),
          like(users.fullName, term),
          like(users.email, term),
          like(orders.orderNumber, term),
          like(appointments.appointmentNumber, term),
        )!,
      );
    }
    const where = and(...conditions);
    const refundedSql = sql<number>`coalesce((select sum(${refunds.amount}) from ${refunds} where ${refunds.paymentId} = ${payments.id} and ${refunds.status} = 'COMPLETED'), 0)`;
    const base = this.db
      .select({
        payment: payments,
        orderNumber: orders.orderNumber,
        appointmentNumber: appointments.appointmentNumber,
        customerName: users.fullName,
        customerEmail: users.email,
        refundedMinor: refundedSql,
      })
      .from(payments)
      .leftJoin(orders, eq(orders.id, payments.orderId))
      .leftJoin(appointments, eq(appointments.id, payments.appointmentId))
      .innerJoin(users, eq(users.id, payments.customerId));
    const countBase = this.db
      .select({ total: sql<number>`count(*)` })
      .from(payments)
      .leftJoin(orders, eq(orders.id, payments.orderId))
      .leftJoin(appointments, eq(appointments.id, payments.appointmentId))
      .innerJoin(users, eq(users.id, payments.customerId));
    const [rows, countRows] = await Promise.all([
      base.where(where).orderBy(desc(payments.createdAt)).limit(query.limit).offset((query.page - 1) * query.limit),
      countBase.where(where),
    ]);
    const total = Number(countRows[0]?.total ?? 0);
    const items = await Promise.all(rows.map((row) => this.mapPayment(row.payment, row, false)));
    return { items, page: query.page, limit: query.limit, total, totalPages: Math.max(1, Math.ceil(total / query.limit)) };
  }

  async getAdminDetail(actor: AuthUser, id: string) {
    const row = await this.loadDetailRow(id);
    if (!row || row.payment.businessId !== actor.businessId) {
      throw new NotFoundException({ code: 'PAYMENT_NOT_FOUND', message: 'Payment not found.' });
    }
    return this.mapDetail(row, true);
  }

  async listForOrder(orderId: string, withQr = true) {
    const rows = await this.db
      .select({ payment: payments, orderNumber: orders.orderNumber })
      .from(payments)
      .leftJoin(orders, eq(orders.id, payments.orderId))
      .where(eq(payments.orderId, orderId))
      .orderBy(desc(payments.createdAt));
    return Promise.all(rows.map((row) => this.mapPayment(row.payment, { orderNumber: row.orderNumber }, withQr)));
  }

  async listForAppointment(appointmentId: string, withQr = true) {
    const rows = await this.db
      .select({ payment: payments, appointmentNumber: appointments.appointmentNumber })
      .from(payments)
      .leftJoin(appointments, eq(appointments.id, payments.appointmentId))
      .where(eq(payments.appointmentId, appointmentId))
      .orderBy(desc(payments.createdAt));
    return Promise.all(rows.map((row) => this.mapPayment(row.payment, { appointmentNumber: row.appointmentNumber }, withQr)));
  }

  // ── Internal helpers ─────────────────────────────────────────────────────
  private async applyOrderPayment(tx: any, payment: typeof payments.$inferSelect, actor: AuthUser) {
    const orderRows = await tx.select().from(orders).where(eq(orders.id, payment.orderId!)).for('update');
    const order = orderRows[0];
    if (!order) throw new NotFoundException({ code: 'ORDER_NOT_FOUND', message: 'Linked order not found.' });
    if (order.status !== 'PENDING_PAYMENT') {
      throw new ConflictException({
        code: 'ORDER_NOT_PAYABLE',
        message: `Order ${order.orderNumber} is ${order.status} and can no longer accept this payment. Reject the payment instead.`,
      });
    }
    const now = new Date();
    await tx.update(orders).set({ status: 'PAID', paidAt: now }).where(eq(orders.id, order.id));
    await tx.insert(orderStatusHistory).values({
      id: randomUUID(),
      orderId: order.id,
      fromStatus: 'PENDING_PAYMENT',
      toStatus: 'PAID',
      note: `Payment ${payment.paymentNumber} approved (${payment.provider} sandbox)`,
      changedBy: actor.id,
    });

    const items = await tx.select().from(orderItems).where(eq(orderItems.orderId, order.id));
    const byVariant = new Map<string, number>();
    for (const item of items) byVariant.set(item.variantId, (byVariant.get(item.variantId) ?? 0) + item.quantity);
    for (const [variantId, qty] of byVariant) {
      const variantRows = await tx.select().from(productVariants).where(eq(productVariants.id, variantId)).for('update');
      const variant = variantRows[0];
      if (!variant) throw new ConflictException({ code: 'VARIANT_MISSING', message: 'A product variant in this order no longer exists.' });
      if (variant.reservedQuantity < qty) {
        throw new ConflictException({ code: 'INVENTORY_RESERVATION_MISSING', message: `Reserved stock for ${variant.sku} is inconsistent. Reject the payment and investigate the order.` });
      }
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
        note: `Order ${order.orderNumber} paid`,
        createdBy: actor.id,
      });
    }
    await this.notifications.create(
      {
        userId: order.customerId,
        type: 'PAYMENT_APPROVED',
        title: 'Payment approved',
        message: `Payment ${payment.paymentNumber} for order ${order.orderNumber} was approved. We are preparing your order.`,
        link: `/account/orders/${order.id}`,
      },
      tx,
    );
  }

  private async applyAppointmentPayment(tx: any, payment: typeof payments.$inferSelect, actor: AuthUser) {
    const apptRows = await tx.select().from(appointments).where(eq(appointments.id, payment.appointmentId!)).for('update');
    const appt = apptRows[0];
    if (!appt) throw new NotFoundException({ code: 'APPOINTMENT_NOT_FOUND', message: 'Linked appointment not found.' });
    if (appt.status !== 'PENDING_PAYMENT') {
      throw new ConflictException({
        code: 'APPOINTMENT_NOT_PAYABLE',
        message: `Appointment ${appt.appointmentNumber} is ${appt.status} and can no longer be confirmed by this payment. Reject the payment instead.`,
      });
    }
    const newPaid = toMinor(appt.paidAmount) + toMinor(payment.amount);
    await tx
      .update(appointments)
      .set({ status: 'CONFIRMED', paidAmount: fromMinor(newPaid), paymentDueAt: null })
      .where(eq(appointments.id, appt.id));
    await tx.insert(appointmentStatusHistory).values({
      id: randomUUID(),
      appointmentId: appt.id,
      fromStatus: 'PENDING_PAYMENT',
      toStatus: 'CONFIRMED',
      note: `Deposit payment ${payment.paymentNumber} approved (${payment.provider} sandbox)`,
      changedBy: actor.id,
    });
    const [staff] = await tx.select({ userId: staffProfiles.userId }).from(staffProfiles).where(eq(staffProfiles.id, appt.staffId)).limit(1);
    await this.notifications.create(
      {
        userId: appt.customerId,
        type: 'APPOINTMENT_CONFIRMED',
        title: 'Appointment confirmed',
        message: `${appt.serviceName} on ${appt.startAt.toISOString()} is confirmed. We look forward to seeing you.`,
        link: `/account/appointments/${appt.id}`,
      },
      tx,
    );
    if (staff) {
      await this.notifications.create(
        {
          userId: staff.userId,
          type: 'NEW_APPOINTMENT',
          title: 'New confirmed appointment',
          message: `${appt.serviceName} — ${appt.appointmentNumber}`,
          link: '/staff',
        },
        tx,
      );
    }
  }

  private async assertOrderPayable(orderId: string, client: Database | any = this.db) {
    const [order] = await client.select({ status: orders.status, orderNumber: orders.orderNumber }).from(orders).where(eq(orders.id, orderId)).limit(1);
    if (!order) throw new NotFoundException({ code: 'ORDER_NOT_FOUND', message: 'Order not found.' });
    if (order.status !== 'PENDING_PAYMENT') {
      throw new ConflictException({ code: 'ORDER_NOT_PAYABLE', message: `Order ${order.orderNumber} is ${order.status} and no longer accepts payment.` });
    }
  }

  private async assertAppointmentPayable(appointmentId: string, client: Database | any = this.db) {
    const [appt] = await client.select({ status: appointments.status, appointmentNumber: appointments.appointmentNumber }).from(appointments).where(eq(appointments.id, appointmentId)).limit(1);
    if (!appt) throw new NotFoundException({ code: 'APPOINTMENT_NOT_FOUND', message: 'Appointment not found.' });
    if (appt.status !== 'PENDING_PAYMENT') {
      throw new ConflictException({ code: 'APPOINTMENT_NOT_PAYABLE', message: `Appointment ${appt.appointmentNumber} is ${appt.status} and no longer accepts payment.` });
    }
  }

  private async loadDetailRow(id: string) {
    const rows = await this.db
      .select({
        payment: payments,
        orderId: orders.id,
        orderNumber: orders.orderNumber,
        orderStatus: orders.status,
        orderCustomerId: orders.customerId,
        appointmentId: appointments.id,
        appointmentNumber: appointments.appointmentNumber,
        appointmentStatus: appointments.status,
        appointmentCustomerId: appointments.customerId,
        customerName: users.fullName,
        customerEmail: users.email,
      })
      .from(payments)
      .leftJoin(orders, eq(orders.id, payments.orderId))
      .leftJoin(appointments, eq(appointments.id, payments.appointmentId))
      .innerJoin(users, eq(users.id, payments.customerId))
      .where(eq(payments.id, id))
      .limit(1);
    return rows[0] ?? null;
  }

  private async mapDetail(row: NonNullable<Awaited<ReturnType<PaymentsService['loadDetailRow']>>>, includeAudit: boolean) {
    const [refundRows, auditRows, refunded] = await Promise.all([
      this.db.select().from(refunds).where(eq(refunds.paymentId, row.payment.id)).orderBy(desc(refunds.createdAt)),
      includeAudit
        ? this.db.select().from(paymentAuditLogs).where(eq(paymentAuditLogs.paymentId, row.payment.id)).orderBy(desc(paymentAuditLogs.createdAt))
        : Promise.resolve([]),
      this.db
        .select({ sum: sql<string>`coalesce(sum(${refunds.amount}), 0)` })
        .from(refunds)
        .where(and(eq(refunds.paymentId, row.payment.id), eq(refunds.status, 'COMPLETED'))),
    ]);
    const mapped = await this.mapPayment(row.payment, { ...row, refundedMinor: toMinor(String(refunded[0]?.sum ?? '0')) }, true);
    return {
      ...mapped,
      sandbox: true,
      customerName: row.customerName,
      customerEmail: row.customerEmail,
      orderNumber: row.orderNumber,
      appointmentNumber: row.appointmentNumber,
      refunds: refundRows.map((refund) => ({
        ...refund,
        amountMinor: toMinor(refund.amount),
        createdAt: refund.createdAt.toISOString(),
        processedAt: refund.processedAt ? refund.processedAt.toISOString() : null,
      })),
      auditLogs: auditRows.map((log) => ({
        id: log.id,
        action: log.action,
        fromStatus: log.fromStatus,
        toStatus: log.toStatus,
        actorId: log.actorId,
        metadata: log.metadata,
        createdAt: log.createdAt.toISOString(),
      })),
    };
  }

  private async mapPayment(
    payment: typeof payments.$inferSelect,
    extra: { orderNumber?: string | null; appointmentNumber?: string | null; customerName?: string; customerEmail?: string; refundedMinor?: number | string | null },
    withQr: boolean,
  ) {
    let qrDataUrl: string | null = null;
    if (withQr && payment.qrPayload && payment.method === 'PROMPTPAY_QR' && (payment.status === 'PENDING' || payment.status === 'SUBMITTED')) {
      qrDataUrl = await QRCode.toDataURL(payment.qrPayload, {
        errorCorrectionLevel: 'M',
        margin: 1,
        width: 320,
        color: { dark: '#171D19', light: '#FFFFFF' },
      });
    }
    const refundedMinor = extra.refundedMinor !== undefined && extra.refundedMinor !== null ? Number(extra.refundedMinor) : undefined;
    return {
      id: payment.id,
      paymentNumber: payment.paymentNumber,
      purpose: payment.purpose,
      method: payment.method,
      provider: payment.provider,
      status: payment.status,
      amount: payment.amount,
      amountMinor: toMinor(payment.amount),
      currency: payment.currency,
      reference: payment.reference,
      transferReference: payment.transferReference,
      qrPayload: payment.qrPayload,
      qrDataUrl,
      slipUrl: payment.slipFile ? `/api/v1/payments/${payment.id}/slip` : null,
      slipOriginalName: payment.slipOriginalName,
      submittedAt: payment.submittedAt ? payment.submittedAt.toISOString() : null,
      reviewedAt: payment.reviewedAt ? payment.reviewedAt.toISOString() : null,
      rejectionReason: payment.rejectionReason,
      paidAt: payment.paidAt ? payment.paidAt.toISOString() : null,
      createdAt: payment.createdAt.toISOString(),
      orderId: payment.orderId,
      appointmentId: payment.appointmentId,
      orderNumber: extra.orderNumber ?? null,
      appointmentNumber: extra.appointmentNumber ?? null,
      customerName: extra.customerName,
      customerEmail: extra.customerEmail,
      refundedAmountMinor: refundedMinor,
      sandbox: true,
    };
  }
}
