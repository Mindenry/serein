import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { and, asc, eq, gt, gte, inArray, ilike, lt, lte, ne, or, sql } from 'drizzle-orm';
import { DateTime } from 'luxon';
import { randomUUID } from 'node:crypto';
import {
  APPOINTMENT_TRANSITIONS,
  BLOCKING_APPOINTMENT_STATUSES,
  BUSINESS_TIMEZONE,
  DEFAULT_SLOT_STEP_MINUTES,
  toMinor,
  type AppointmentStatus,
} from '@serein/shared';
import { DB } from '../../db/client';
import type { Database } from '../../db/client';
import {
  appointments,
  appointmentItems,
  appointmentStatusHistory,
  bookingHolds,
  businesses,
  couponRedemptions,
  memberships,
  payments,
  paymentAuditLogs,
  rewardRedemptions,
  services,
  staffBreaks,
  staffProfiles,
  staffSchedules,
  staffServices,
  staffTimeOff,
  users,
} from '../../db/schema';
import type { AuthUser, RequestMeta } from '../../common/types';
import { makeBusinessNumber } from '../../common/ids';
import { AuditService } from '../audit/audit.service';
import { MembershipService } from '../membership/membership.service';
import { NotificationsService } from '../notifications/notifications.service';
import { PaymentsService } from '../payments/payments.service';
import { PromotionsService } from '../promotions/promotions.service';
import { SettingsService } from '../settings/settings.service';

const TZ = BUSINESS_TIMEZONE;

function dateKeyToUtc(date: string): { start: Date; end: Date; dateTime: DateTime } {
  const dt = DateTime.fromISO(date, { zone: TZ });
  if (!dt.isValid) throw new BadRequestException({ code: 'INVALID_DATE', message: 'Date must be a valid YYYY-MM-DD value.' });
  return { start: dt.startOf('day').toUTC().toJSDate(), end: dt.plus({ days: 1 }).startOf('day').toUTC().toJSDate(), dateTime: dt };
}

function timePart(value: string): number {
  const [h, m] = value.split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
}

@Injectable()
export class BookingService {
  constructor(
    @Inject(DB) private readonly db: Database,
    private readonly settings: SettingsService,
    private readonly promotions: PromotionsService,
    private readonly payments: PaymentsService,
    private readonly membership: MembershipService,
    private readonly notifications: NotificationsService,
    private readonly audit: AuditService,
  ) {}

  // ── Availability ─────────────────────────────────────────────────────────
  async availability(
    params: { serviceId: string; date: string; staffId?: string },
    client: Database | any = this.db,
    options: { excludeHoldId?: string; excludeAppointmentId?: string; now?: Date } = {},
  ) {
    const now = options.now ?? new Date();
    const [service] = await client.select().from(services).where(and(eq(services.id, params.serviceId), eq(services.isActive, true))).limit(1);
    if (!service) throw new NotFoundException({ code: 'SERVICE_NOT_FOUND', message: 'Service not found or not bookable.' });
    const { start: dayStartUtc, end: dayEndUtc, dateTime } = dateKeyToUtc(params.date);
    const today = DateTime.now().setZone(TZ).startOf('day');
    if (dateTime.startOf('day') < today) {
      return { date: params.date, serviceId: service.id, durationMinutes: service.durationMinutes, bufferMinutes: service.bufferMinutes, timezone: TZ, slots: [] };
    }
    if (dateTime.startOf('day') > today.plus({ days: 90 })) {
      throw new BadRequestException({ code: 'DATE_TOO_FAR', message: 'Bookings can be made up to 90 days ahead.' });
    }
    const dayOfWeek = dateTime.weekday % 7; // Luxon: 1=Mon..7=Sun → 0=Sun..6=Sat

    const staffConditions = [
      eq(staffServices.serviceId, service.id),
      eq(staffProfiles.isActive, true),
      eq(staffProfiles.isBookable, true),
      eq(users.isActive, true),
    ];
    if (params.staffId) staffConditions.push(eq(staffProfiles.id, params.staffId));
    const staff = await client
      .select({
        id: staffProfiles.id,
        displayName: staffProfiles.displayName,
        title: staffProfiles.title,
        color: staffProfiles.color,
      })
      .from(staffServices)
      .innerJoin(staffProfiles, eq(staffProfiles.id, staffServices.staffId))
      .innerJoin(users, eq(users.id, staffProfiles.userId))
      .where(and(...staffConditions))
      .orderBy(asc(staffProfiles.displayName));
    if (params.staffId && staff.length === 0) {
      throw new BadRequestException({ code: 'STAFF_UNAVAILABLE', message: 'The selected staff member does not offer this service.' });
    }

    const dayEndPlus = new Date(dayEndUtc.getTime() + 26 * 3_600_000);
    const slots: Array<{
      startAt: string;
      endAt: string;
      localStart: string;
      localEnd: string;
      staffId: string;
      staffName: string;
      staffTitle: string;
      staffColor: string;
    }> = [];

    for (const member of staff) {
      const [schedules, breaks, timeOff, existing, holds] = await Promise.all([
        client.select().from(staffSchedules).where(and(eq(staffSchedules.staffId, member.id), eq(staffSchedules.dayOfWeek, dayOfWeek), eq(staffSchedules.isActive, true))),
        client.select().from(staffBreaks).where(and(eq(staffBreaks.staffId, member.id), eq(staffBreaks.dayOfWeek, dayOfWeek))),
        client
          .select()
          .from(staffTimeOff)
          .where(and(eq(staffTimeOff.staffId, member.id), eq(staffTimeOff.status, 'APPROVED'), lt(staffTimeOff.startAt, dayEndUtc), gt(staffTimeOff.endAt, dayStartUtc))),
        client
          .select({ id: appointments.id, startAt: appointments.startAt, bufferEndAt: appointments.bufferEndAt })
          .from(appointments)
          .where(
            and(
              eq(appointments.staffId, member.id),
              inArray(appointments.status, BLOCKING_APPOINTMENT_STATUSES),
              lt(appointments.startAt, dayEndPlus),
              gt(appointments.bufferEndAt, dayStartUtc),
              options.excludeAppointmentId ? ne(appointments.id, options.excludeAppointmentId) : sql`1=1`,
            ),
          ),
        client
          .select({ id: bookingHolds.id, startAt: bookingHolds.startAt, bufferEndAt: bookingHolds.bufferEndAt })
          .from(bookingHolds)
          .where(
            and(
              eq(bookingHolds.staffId, member.id),
              eq(bookingHolds.status, 'ACTIVE'),
              gt(bookingHolds.expiresAt, now),
              lt(bookingHolds.startAt, dayEndPlus),
              gt(bookingHolds.bufferEndAt, dayStartUtc),
              options.excludeHoldId ? ne(bookingHolds.id, options.excludeHoldId) : sql`1=1`,
            ),
          ),
      ]);

      const blocks: Array<[number, number]> = [];
      for (const interval of timeOff) {
        blocks.push([interval.startAt.getTime(), interval.endAt.getTime()]);
      }
      for (const interval of [...existing, ...holds]) {
        blocks.push([interval.startAt.getTime(), interval.bufferEndAt.getTime()]);
      }
      const breakBlocks: Array<[number, number]> = breaks.map((item: { startTime: string; endTime: string }) => {
        const start = dateTime.startOf('day').plus({ minutes: timePart(item.startTime) }).toUTC().toMillis();
        const end = dateTime.startOf('day').plus({ minutes: timePart(item.endTime) }).toUTC().toMillis();
        return [start, end];
      });

      for (const schedule of schedules) {
        const windowStart = dateTime.startOf('day').plus({ minutes: timePart(schedule.startTime) });
        const windowEnd = dateTime.startOf('day').plus({ minutes: timePart(schedule.endTime) });
        if (windowEnd <= windowStart) continue;
        let cursor = windowStart;
        while (true) {
          const slotEnd = cursor.plus({ minutes: service.durationMinutes });
          const bufferEnd = slotEnd.plus({ minutes: service.bufferMinutes });
          if (bufferEnd > windowEnd || slotEnd > windowEnd) break;
          const startMs = cursor.toUTC().toMillis();
          const endMs = bufferEnd.toUTC().toMillis();
          const inFuture = startMs > now.getTime() + 60_000;
          const overlapsBlock = blocks.some(([blockStart, blockEnd]) => startMs < blockEnd && blockStart < endMs);
          const overlapsBreak = breakBlocks.some(([blockStart, blockEnd]) => startMs < blockEnd && blockStart < endMs);
          if (inFuture && !overlapsBlock && !overlapsBreak) {
            slots.push({
              startAt: cursor.toUTC().toISO()!,
              endAt: slotEnd.toUTC().toISO()!,
              localStart: cursor.toFormat('HH:mm'),
              localEnd: slotEnd.toFormat('HH:mm'),
              staffId: member.id,
              staffName: member.displayName,
              staffTitle: member.title,
              staffColor: member.color,
            });
          }
          cursor = cursor.plus({ minutes: DEFAULT_SLOT_STEP_MINUTES });
        }
      }
    }
    slots.sort((a, b) => a.startAt.localeCompare(b.startAt) || a.staffName.localeCompare(b.staffName));
    return {
      date: params.date,
      serviceId: service.id,
      durationMinutes: service.durationMinutes,
      bufferMinutes: service.bufferMinutes,
      timezone: TZ,
      slots,
    };
  }

  // ── Quote ────────────────────────────────────────────────────────────────
  async quoteBooking(user: AuthUser | null, input: { serviceId: string; couponCode?: string }) {
    const [business] = await this.db.select({ id: businesses.id }).from(businesses).limit(1);
    if (!business) throw new NotFoundException({ code: 'BUSINESS_NOT_FOUND', message: 'Business is not configured.' });
    const [service] = await this.db.select().from(services).where(and(eq(services.id, input.serviceId), eq(services.isActive, true))).limit(1);
    if (!service) throw new NotFoundException({ code: 'SERVICE_NOT_FOUND', message: 'Service not found.' });
    const priceMinor = toMinor(service.price);
    const configuredDeposit = toMinor(service.depositAmount);
    let discountMinor = 0;
    let coupon: { code: string; name: string; discountMinor: number } | null = null;
    let couponError: string | null = null;
    if (input.couponCode) {
      const evaluation = await this.promotions.evaluate({
        code: input.couponCode,
        businessId: business.id,
        customerId: user?.role === 'CUSTOMER' ? user.id : null,
        scope: 'SERVICE',
        lines: [{ targetId: service.id, lineTotalMinor: priceMinor }],
        subtotalMinor: priceMinor,
      });
      if (evaluation.ok) {
        discountMinor = Math.min(evaluation.discountMinor, priceMinor);
        coupon = { code: evaluation.coupon.code, name: evaluation.coupon.name, discountMinor };
      } else {
        couponError = evaluation.error;
      }
    }
    const totalMinor = priceMinor - discountMinor;
    const payableNowMinor = configuredDeposit > 0 ? Math.min(configuredDeposit, totalMinor) : totalMinor;
    return {
      serviceId: service.id,
      serviceName: service.name,
      priceMinor,
      discountMinor,
      totalMinor,
      depositMinor: payableNowMinor,
      payableNowMinor,
      coupon,
      couponError,
    };
  }

  // ── Holds ────────────────────────────────────────────────────────────────
  async createHold(
    user: AuthUser,
    input: { serviceId: string; staffId?: string | null; startAt: string; idempotencyKey?: string },
    meta: RequestMeta,
  ) {
    const startAt = new Date(input.startAt);
    if (Number.isNaN(startAt.getTime())) throw new BadRequestException({ code: 'INVALID_START', message: 'Invalid appointment start time.' });
    const now = new Date();
    if (startAt.getTime() < now.getTime() + 60_000) {
      throw new BadRequestException({ code: 'SLOT_IN_PAST', message: 'Choose a time at least a minute in the future.' });
    }
    if (startAt.getTime() > now.getTime() + 91 * 86_400_000) {
      throw new BadRequestException({ code: 'DATE_TOO_FAR', message: 'Bookings can be made up to 90 days ahead.' });
    }
    const [business] = await this.db.select({ id: businesses.id }).from(businesses).limit(1);
    if (!business) throw new NotFoundException({ code: 'BUSINESS_NOT_FOUND', message: 'Business is not configured.' });
    const holdMinutes = await this.settings.getNumber(business.id, 'bookingHoldMinutes');
    const date = DateTime.fromJSDate(startAt).setZone(TZ).toISODate();
    if (!date) throw new BadRequestException({ code: 'INVALID_START', message: 'Invalid appointment start time.' });

    await this.membership.ensureMembership(user.id);
    let holdRow: typeof bookingHolds.$inferSelect | undefined;
    // READ COMMITTED ensures that after waiting for the staff row lock, the
    // availability queries see the hold/appointment just committed by the winner.
    await this.db.transaction(async (tx) => {
      // Per-customer mutex: serialises idempotent retries for the same customer.
      await tx.select({ id: memberships.id }).from(memberships).where(eq(memberships.customerId, user.id)).for('update');
      if (input.idempotencyKey) {
        const [existing] = await tx
          .select()
          .from(bookingHolds)
          .where(and(eq(bookingHolds.customerId, user.id), eq(bookingHolds.idempotencyKey, input.idempotencyKey)))
          .limit(1);
        if (existing) {
          holdRow = existing;
          return;
        }
      }
      const [service] = await tx.select().from(services).where(and(eq(services.id, input.serviceId), eq(services.isActive, true))).limit(1);
      if (!service) throw new NotFoundException({ code: 'SERVICE_NOT_FOUND', message: 'Service not found or not bookable.' });

      // Lock candidate staff rows in a deterministic order. This is the
      // serialisation point that makes overlap checks safe under concurrency.
      const candidateConds = [
        eq(staffServices.serviceId, service.id),
        eq(staffProfiles.isActive, true),
        eq(staffProfiles.isBookable, true),
        eq(users.isActive, true),
      ];
      if (input.staffId) candidateConds.push(eq(staffProfiles.id, input.staffId));
      const candidateIds = (
        await tx
          .select({ id: staffProfiles.id })
          .from(staffServices)
          .innerJoin(staffProfiles, eq(staffProfiles.id, staffServices.staffId))
          .innerJoin(users, eq(users.id, staffProfiles.userId))
          .where(and(...candidateConds))
          .orderBy(asc(staffProfiles.id))
      ).map((row: { id: string }) => row.id);
      if (candidateIds.length === 0) {
        throw new BadRequestException({ code: 'STAFF_UNAVAILABLE', message: 'No staff member is available for this service.' });
      }
      const lockedStaff: Array<{ id: string }> = await tx
        .select({ id: staffProfiles.id })
        .from(staffProfiles)
        .where(inArray(staffProfiles.id, candidateIds))
        .orderBy(asc(staffProfiles.id))
        .for('update');
      if (lockedStaff.length !== candidateIds.length) {
        throw new ConflictException({ code: 'STAFF_UNAVAILABLE', message: 'The selected staff member is no longer available.' });
      }

      let selected: { staffId: string; slot: { startAt: string; endAt: string } } | null = null;
      for (const candidateId of candidateIds) {
        const availability = await this.availability({ serviceId: service.id, date, staffId: candidateId }, tx, { now });
        const match = availability.slots.find((slot: { startAt: string }) => new Date(slot.startAt).getTime() === startAt.getTime());
        if (match) {
          selected = { staffId: candidateId, slot: { startAt: match.startAt, endAt: match.endAt } };
          break;
        }
      }
      if (!selected) {
        throw new ConflictException({ code: 'SLOT_UNAVAILABLE', message: 'That time is no longer available. Please choose another slot.' });
      }
      const selectedStaffId = selected.staffId;
      const [assignment] = await tx
        .select({ id: staffServices.serviceId })
        .from(staffServices)
        .where(and(eq(staffServices.staffId, selectedStaffId), eq(staffServices.serviceId, service.id)))
        .limit(1);
      if (!assignment) throw new ConflictException({ code: 'SLOT_UNAVAILABLE', message: 'That time is no longer available. Please choose another slot.' });

      const startUtc = new Date(selected.slot.startAt);
      const endUtc = new Date(selected.slot.endAt);
      const bufferEndUtc = new Date(endUtc.getTime() + service.bufferMinutes * 60_000);
      const expiresAt = new Date(now.getTime() + holdMinutes * 60_000);
      const [customer] = await tx.select({ branchId: users.branchId }).from(users).where(eq(users.id, user.id)).limit(1);
      const id = randomUUID();
      await tx.insert(bookingHolds).values({
        id,
        businessId: business.id,
        branchId: customer?.branchId ?? '',
        customerId: user.id,
        staffId: selectedStaffId,
        serviceId: service.id,
        startAt: startUtc,
        endAt: endUtc,
        bufferEndAt: bufferEndUtc,
        expiresAt,
        status: 'ACTIVE',
        idempotencyKey: input.idempotencyKey ?? null,
      });
      const [saved] = await tx.select().from(bookingHolds).where(eq(bookingHolds.id, id)).limit(1);
      holdRow = saved;
      await this.audit.log(
        {
          actor: user,
          action: 'booking.hold_created',
          entityType: 'booking_hold',
          entityId: id,
          summary: `Held ${service.name} at ${selected.slot.startAt} with staff ${selectedStaffId} until ${expiresAt.toISOString()}`,
          meta,
        },
        tx,
      );
    }, { isolationLevel: 'read committed' });
    if (!holdRow) throw new ConflictException({ code: 'HOLD_NOT_CREATED', message: 'Could not create the booking hold. Please try again.' });
    return this.mapHold(holdRow);
  }

  async getHold(user: AuthUser, id: string) {
    const [hold] = await this.db.select().from(bookingHolds).where(eq(bookingHolds.id, id)).limit(1);
    if (!hold) throw new NotFoundException({ code: 'HOLD_NOT_FOUND', message: 'Booking hold not found.' });
    if (hold.customerId !== user.id) throw new ForbiddenException({ code: 'FORBIDDEN', message: 'You cannot access this hold.' });
    return this.mapHold(hold);
  }

  async releaseHold(user: AuthUser, id: string) {
    const [hold] = await this.db.select().from(bookingHolds).where(eq(bookingHolds.id, id)).limit(1);
    if (!hold) throw new NotFoundException({ code: 'HOLD_NOT_FOUND', message: 'Booking hold not found.' });
    if (hold.customerId !== user.id) throw new ForbiddenException({ code: 'FORBIDDEN', message: 'You cannot access this hold.' });
    if (hold.status === 'ACTIVE') {
      await this.db.update(bookingHolds).set({ status: 'RELEASED' }).where(eq(bookingHolds.id, id));
    }
    return { ok: true };
  }

  private async mapHold(hold: typeof bookingHolds.$inferSelect) {
    const [staff] = await this.db.select({ displayName: staffProfiles.displayName }).from(staffProfiles).where(eq(staffProfiles.id, hold.staffId)).limit(1);
    const effectiveStatus = hold.status === 'ACTIVE' && hold.expiresAt.getTime() <= Date.now() ? 'EXPIRED' : hold.status;
    return {
      id: hold.id,
      serviceId: hold.serviceId,
      staffId: hold.staffId,
      staffName: staff?.displayName ?? 'Staff',
      startAt: hold.startAt.toISOString(),
      endAt: hold.endAt.toISOString(),
      expiresAt: hold.expiresAt.toISOString(),
      status: effectiveStatus,
    };
  }

  async cleanupExpiredHolds(now = new Date()): Promise<number> {
    const result = await this.db
      .update(bookingHolds)
      .set({ status: 'EXPIRED' })
      .where(and(eq(bookingHolds.status, 'ACTIVE'), lte(bookingHolds.expiresAt, now)));
    return result.rowCount ?? 0;
  }

  // ── Appointments ─────────────────────────────────────────────────────────
  async createAppointment(
    user: AuthUser,
    input: { holdId: string; couponCode?: string; customerNotes?: string; paymentMethod?: 'PROMPTPAY_QR' | 'BANK_TRANSFER' | 'SANDBOX_CARD'; idempotencyKey: string },
    meta: RequestMeta,
  ) {
    await this.membership.ensureMembership(user.id);
    const now = new Date();
    let appointmentId = '';
    await this.db.transaction(async (tx) => {
      await tx.select({ id: memberships.id }).from(memberships).where(eq(memberships.customerId, user.id)).for('update');
      // Revalidation below runs after locking the staff row; READ COMMITTED makes
      // it observe holds/appointments committed while this transaction waited.
      const [existing] = await tx
        .select({ id: appointments.id })
        .from(appointments)
        .where(and(eq(appointments.customerId, user.id), eq(appointments.idempotencyKey, input.idempotencyKey)))
        .limit(1);
      if (existing) {
        appointmentId = existing.id;
        return;
      }
      const [hold] = await tx.select().from(bookingHolds).where(eq(bookingHolds.id, input.holdId)).for('update');
      if (!hold) throw new NotFoundException({ code: 'HOLD_NOT_FOUND', message: 'Booking hold not found.' });
      if (hold.customerId !== user.id) throw new ForbiddenException({ code: 'FORBIDDEN', message: 'This hold belongs to another customer.' });
      if (hold.status !== 'ACTIVE') {
        throw new ConflictException({ code: 'HOLD_NOT_ACTIVE', message: `This booking hold is ${hold.status.toLowerCase()}. Please choose a time again.` });
      }
      if (hold.expiresAt.getTime() <= now.getTime()) {
        throw new ConflictException({ code: 'HOLD_EXPIRED', message: 'Your 10-minute hold has expired. Please choose a time again.' });
      }
      const [service] = await tx.select().from(services).where(and(eq(services.id, hold.serviceId), eq(services.isActive, true))).limit(1);
      if (!service) throw new ConflictException({ code: 'SERVICE_UNAVAILABLE', message: 'This service is no longer available.' });

      // Serialise with holds/reschedules for this staff member, then revalidate.
      const lockedStaff = await tx.select({ id: staffProfiles.id, userId: staffProfiles.userId }).from(staffProfiles).where(eq(staffProfiles.id, hold.staffId)).for('update');
      if (!lockedStaff[0]) throw new ConflictException({ code: 'STAFF_UNAVAILABLE', message: 'The selected staff member is no longer available.' });
      const date = DateTime.fromJSDate(hold.startAt).setZone(TZ).toISODate()!;
      const availability = await this.availability({ serviceId: service.id, date, staffId: hold.staffId }, tx, { excludeHoldId: hold.id, now });
      const stillFree = availability.slots.some((slot: { startAt: string }) => new Date(slot.startAt).getTime() === hold.startAt.getTime());
      if (!stillFree) {
        throw new ConflictException({ code: 'SLOT_UNAVAILABLE', message: 'The selected time is no longer available. Please choose another slot.' });
      }

      const priceMinor = toMinor(service.price);
      const configuredDeposit = toMinor(service.depositAmount);
      let discountMinor = 0;
      let couponId: string | null = null;
      let couponCode: string | null = null;
      if (input.couponCode) {
        const evaluation = await this.promotions.evaluate(
          {
            code: input.couponCode,
            businessId: hold.businessId,
            customerId: user.id,
            scope: 'SERVICE',
            lines: [{ targetId: service.id, lineTotalMinor: priceMinor }],
            subtotalMinor: priceMinor,
          },
          tx,
          true,
        );
        if (!evaluation.ok) throw new BadRequestException({ code: evaluation.code, message: evaluation.error });
        discountMinor = Math.min(evaluation.discountMinor, priceMinor);
        couponId = evaluation.coupon.id;
        couponCode = evaluation.coupon.code;
      }
      const totalMinor = priceMinor - discountMinor;
      const payableNowMinor = configuredDeposit > 0 ? Math.min(configuredDeposit, totalMinor) : totalMinor;
      const status: AppointmentStatus = payableNowMinor > 0 ? 'PENDING_PAYMENT' : 'CONFIRMED';
      const paymentWindow = await this.settings.getNumber(hold.businessId, 'appointmentPaymentWindowMinutes');
      const appointmentNumber = makeBusinessNumber('SA');
      appointmentId = randomUUID();
      const endAt = new Date(hold.startAt.getTime() + service.durationMinutes * 60_000);
      const bufferEndAt = new Date(endAt.getTime() + service.bufferMinutes * 60_000);
      await tx.insert(appointments).values({
        id: appointmentId,
        businessId: hold.businessId,
        branchId: hold.branchId,
        appointmentNumber,
        customerId: user.id,
        staffId: hold.staffId,
        serviceId: service.id,
        serviceName: service.name,
        durationMinutes: service.durationMinutes,
        bufferMinutes: service.bufferMinutes,
        startAt: hold.startAt,
        endAt,
        bufferEndAt,
        status,
        price: service.price,
        discountAmount: (discountMinor / 100).toFixed(2),
        totalAmount: (totalMinor / 100).toFixed(2),
        depositAmount: (payableNowMinor / 100).toFixed(2),
        paidAmount: '0.00',
        couponId,
        couponCode,
        customerNotes: input.customerNotes || null,
        holdId: hold.id,
        idempotencyKey: input.idempotencyKey,
        paymentDueAt: status === 'PENDING_PAYMENT' ? new Date(now.getTime() + paymentWindow * 60_000) : null,
      });
      await tx.insert(appointmentItems).values({
        id: randomUUID(),
        appointmentId,
        itemType: 'SERVICE',
        serviceId: service.id,
        name: service.name,
        durationMinutes: service.durationMinutes,
        unitPrice: service.price,
        quantity: 1,
        lineTotal: service.price,
      });
      await tx.update(bookingHolds).set({ status: 'CONSUMED' }).where(eq(bookingHolds.id, hold.id));
      if (couponId) {
        await tx.insert(couponRedemptions).values({
          id: randomUUID(),
          couponId,
          customerId: user.id,
          appointmentId,
          discountAmount: (discountMinor / 100).toFixed(2),
        });
        await tx
          .update(rewardRedemptions)
          .set({ status: 'USED' })
          .where(and(eq(rewardRedemptions.couponId, couponId), eq(rewardRedemptions.status, 'ACTIVE')));
      }
      await tx.insert(appointmentStatusHistory).values({
        id: randomUUID(),
        appointmentId,
        fromStatus: null,
        toStatus: status,
        note: status === 'PENDING_PAYMENT' ? 'Appointment created; awaiting deposit payment' : 'Appointment confirmed',
        changedBy: user.id,
      });
      if (payableNowMinor > 0) {
        await this.payments.createPayment(tx, {
          appointmentId,
          customerId: user.id,
          amountMinor: payableNowMinor,
          method: input.paymentMethod ?? 'BANK_TRANSFER',
          purpose: configuredDeposit > 0 ? 'DEPOSIT' : 'BALANCE',
          businessId: hold.businessId,
          branchId: hold.branchId,
          description: `${appointmentNumber} — ${service.name}`,
        });
      }
      const staffUser = lockedStaff[0];
      const dueText = status === 'PENDING_PAYMENT' ? ` Pay ฿${(payableNowMinor / 100).toFixed(2)} within ${paymentWindow} minutes to confirm.` : '';
      await this.notifications.create(
        {
          userId: user.id,
          type: status === 'PENDING_PAYMENT' ? 'APPOINTMENT_PENDING_PAYMENT' : 'APPOINTMENT_CONFIRMED',
          title: status === 'PENDING_PAYMENT' ? 'Appointment held — payment needed' : 'Appointment confirmed',
          message: `${service.name} · ${appointmentNumber}.${dueText}`,
          link: `/account/appointments/${appointmentId}`,
        },
        tx,
      );
      if (status === 'CONFIRMED') {
        await this.notifications.create(
          {
            userId: staffUser.userId,
            type: 'NEW_APPOINTMENT',
            title: 'New confirmed appointment',
            message: `${service.name} — ${appointmentNumber}`,
            link: '/staff',
          },
          tx,
        );
      }
      await this.audit.log(
        {
          actor: user,
          action: 'appointment.created',
          entityType: 'appointment',
          entityId: appointmentId,
          summary: `${appointmentNumber}: ${service.name} at ${hold.startAt.toISOString()} (${status})`,
          after: { status, total: (totalMinor / 100).toFixed(2), payableNow: (payableNowMinor / 100).toFixed(2), couponCode },
          meta,
        },
        tx,
      );
    }, { isolationLevel: 'read committed' });
    return this.getAppointmentForActor(user, appointmentId);
  }

  async expiryCandidates(now = new Date()) {
    return this.db
      .select({ id: appointments.id, appointmentNumber: appointments.appointmentNumber })
      .from(appointments)
      .where(and(eq(appointments.status, 'PENDING_PAYMENT'), lte(appointments.paymentDueAt, now)));
  }

  async expirePendingAppointments(now = new Date()): Promise<number> {
    const candidates = await this.expiryCandidates(now);
    let expired = 0;
    for (const candidate of candidates) {
      await this.db.transaction(async (tx) => {
        const rows = await tx.select().from(appointments).where(eq(appointments.id, candidate.id)).for('update');
        const appt = rows[0];
        if (!appt || appt.status !== 'PENDING_PAYMENT' || !appt.paymentDueAt || appt.paymentDueAt.getTime() > now.getTime()) return;
        const [submitted] = await tx
          .select({ id: payments.id })
          .from(payments)
          .where(and(eq(payments.appointmentId, appt.id), eq(payments.status, 'SUBMITTED')))
          .limit(1);
        if (submitted) return; // staff still needs to review the submitted slip
        await tx
          .update(appointments)
          .set({ status: 'EXPIRED', cancelledAt: now, cancelReason: 'Deposit was not paid before the payment window expired' })
          .where(eq(appointments.id, appt.id));
        await tx.insert(appointmentStatusHistory).values({
          id: randomUUID(),
          appointmentId: appt.id,
          fromStatus: 'PENDING_PAYMENT',
          toStatus: 'EXPIRED',
          note: 'Payment window expired automatically',
        });
        const openPayments = await tx.select().from(payments).where(and(eq(payments.appointmentId, appt.id), inArray(payments.status, ['PENDING', 'REJECTED'])));
        for (const payment of openPayments) {
          if (payment.status === 'PENDING') {
            await tx.update(payments).set({ status: 'REJECTED', rejectionReason: 'Appointment expired before payment', reviewedAt: now }).where(eq(payments.id, payment.id));
            await tx.insert(paymentAuditLogs).values({
              id: randomUUID(),
              paymentId: payment.id,
              action: 'REJECTED',
              fromStatus: 'PENDING',
              toStatus: 'REJECTED',
              metadata: { reason: 'Appointment expired before payment' },
            });
          }
        }
        if (appt.couponId) {
          await tx.delete(couponRedemptions).where(eq(couponRedemptions.appointmentId, appt.id));
          await tx
            .update(rewardRedemptions)
            .set({ status: 'ACTIVE' })
            .where(and(eq(rewardRedemptions.couponId, appt.couponId), eq(rewardRedemptions.status, 'USED')));
        }
        await this.notifications.create(
          {
            userId: appt.customerId,
            type: 'APPOINTMENT_EXPIRED',
            title: 'Appointment hold expired',
            message: `${appt.serviceName} (${appt.appointmentNumber}) was released because payment was not completed in time.`,
            link: '/booking',
          },
          tx,
        );
        await this.audit.log(
          {
            businessId: appt.businessId,
            action: 'appointment.expired',
            entityType: 'appointment',
            entityId: appt.id,
            summary: `${appt.appointmentNumber}: expired unpaid`,
          },
          tx,
        );
        expired += 1;
      });
    }
    return expired;
  }

  async listMyAppointments(user: AuthUser, query: { page: number; limit: number; status?: string; upcoming?: string }) {
    const conditions = [eq(appointments.customerId, user.id)];
    if (query.status) conditions.push(sql`${appointments.status} = ${query.status}`);
    if (query.upcoming === 'true') {
      conditions.push(gte(appointments.startAt, new Date()));
      conditions.push(inArray(appointments.status, ['PENDING_PAYMENT', 'PENDING_CONFIRMATION', 'CONFIRMED']));
    }
    return this.paginatedAppointments(and(...conditions), query.page, query.limit, false);
  }

  async listAppointments(
    actor: AuthUser,
    query: {
      page: number;
      limit: number;
      date?: string;
      from?: string;
      to?: string;
      status?: string;
      staffId?: string;
      search?: string;
    },
  ) {
    const conditions = [eq(appointments.businessId, actor.businessId)];
    if (actor.role === 'STAFF') {
      if (!actor.staffProfileId) throw new ForbiddenException({ code: 'FORBIDDEN', message: 'Staff profile not linked.' });
      conditions.push(eq(appointments.staffId, actor.staffProfileId));
    } else if (query.staffId) {
      conditions.push(eq(appointments.staffId, query.staffId));
    }
    if (query.date) {
      const { start, end } = dateKeyToUtc(query.date);
      conditions.push(gte(appointments.startAt, start), lt(appointments.startAt, end));
    }
    if (query.from) conditions.push(gte(appointments.startAt, dateKeyToUtc(query.from).start));
    if (query.to) conditions.push(lt(appointments.startAt, dateKeyToUtc(query.to).end));
    if (query.status) conditions.push(sql`${appointments.status} = ${query.status}`);
    if (query.search) {
      const term = `%${query.search}%`;
      conditions.push(or(ilike(appointments.appointmentNumber, term), ilike(users.fullName, term), ilike(users.email, term), ilike(appointments.serviceName, term))!);
    }
    return this.paginatedAppointments(and(...conditions), query.page, query.limit, true);
  }

  private async paginatedAppointments(where: any, page: number, limit: number, includeCustomer: boolean) {
    const base = this.db
      .select({
        appointment: appointments,
        serviceImageUrl: services.imageUrl,
        staffName: staffProfiles.displayName,
        staffColor: staffProfiles.color,
        customerName: users.fullName,
        customerEmail: users.email,
        customerPhone: users.phone,
      })
      .from(appointments)
      .innerJoin(services, eq(services.id, appointments.serviceId))
      .innerJoin(staffProfiles, eq(staffProfiles.id, appointments.staffId))
      .innerJoin(users, eq(users.id, appointments.customerId));
    const countBase = this.db
      .select({ total: sql<number>`count(*)::int` })
      .from(appointments)
      .innerJoin(services, eq(services.id, appointments.serviceId))
      .innerJoin(staffProfiles, eq(staffProfiles.id, appointments.staffId))
      .innerJoin(users, eq(users.id, appointments.customerId));
    const [rows, countRows] = await Promise.all([
      base.where(where).orderBy(asc(appointments.startAt)).limit(limit).offset((page - 1) * limit),
      countBase.where(where),
    ]);
    const total = Number(countRows[0]?.total ?? 0);
    return {
      items: rows.map((row) => this.mapAppointment(row, includeCustomer)),
      page,
      limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    };
  }

  private mapAppointment(row: Record<string, any>, includeCustomer = true) {
    const appt: typeof appointments.$inferSelect = row.appointment;
    return {
      id: appt.id,
      appointmentNumber: appt.appointmentNumber,
      status: appt.status,
      startAt: appt.startAt.toISOString(),
      endAt: appt.endAt.toISOString(),
      price: appt.price,
      discountAmount: appt.discountAmount,
      totalAmount: appt.totalAmount,
      depositAmount: appt.depositAmount,
      paidAmount: appt.paidAmount,
      serviceId: appt.serviceId,
      serviceName: appt.serviceName,
      serviceImageUrl: row.serviceImageUrl ?? null,
      durationMinutes: appt.durationMinutes,
      staffId: appt.staffId,
      staffName: row.staffName,
      staffColor: row.staffColor,
      customerId: appt.customerId,
      ...(includeCustomer
        ? { customerName: row.customerName, customerEmail: row.customerEmail, customerPhone: row.customerPhone }
        : {}),
      couponCode: appt.couponCode,
      paymentDueAt: appt.paymentDueAt ? appt.paymentDueAt.toISOString() : null,
      createdAt: appt.createdAt.toISOString(),
    };
  }

  async getAppointmentForActor(actor: AuthUser, id: string) {
    const [appt] = await this.db.select().from(appointments).where(eq(appointments.id, id)).limit(1);
    if (!appt) throw new NotFoundException({ code: 'APPOINTMENT_NOT_FOUND', message: 'Appointment not found.' });
    if (actor.role === 'CUSTOMER') {
      if (appt.customerId !== actor.id) throw new ForbiddenException({ code: 'FORBIDDEN', message: 'You cannot access this appointment.' });
    } else if (actor.role === 'STAFF') {
      if (!actor.staffProfileId || appt.staffId !== actor.staffProfileId) throw new ForbiddenException({ code: 'FORBIDDEN', message: 'You can only access your own appointments.' });
    } else if (appt.businessId !== actor.businessId) {
      throw new ForbiddenException({ code: 'FORBIDDEN', message: 'You cannot access this appointment.' });
    }
    const rows = await this.db
      .select({
        appointment: appointments,
        serviceImageUrl: services.imageUrl,
        staffName: staffProfiles.displayName,
        staffColor: staffProfiles.color,
        customerName: users.fullName,
        customerEmail: users.email,
        customerPhone: users.phone,
      })
      .from(appointments)
      .innerJoin(services, eq(services.id, appointments.serviceId))
      .innerJoin(staffProfiles, eq(staffProfiles.id, appointments.staffId))
      .innerJoin(users, eq(users.id, appointments.customerId))
      .where(eq(appointments.id, id))
      .limit(1);
    const row = rows[0];
    if (!row) throw new NotFoundException({ code: 'APPOINTMENT_NOT_FOUND', message: 'Appointment not found.' });
    const [paymentList, history] = await Promise.all([
      this.payments.listForAppointment(id, true),
      this.db.select().from(appointmentStatusHistory).where(eq(appointmentStatusHistory.appointmentId, id)).orderBy(asc(appointmentStatusHistory.createdAt)),
    ]);
    return {
      ...this.mapAppointment(row, true),
      customerNotes: appt.customerNotes,
      internalNotes: appt.internalNotes,
      checkedInAt: appt.checkedInAt ? appt.checkedInAt.toISOString() : null,
      startedAt: appt.startedAt ? appt.startedAt.toISOString() : null,
      completedAt: appt.completedAt ? appt.completedAt.toISOString() : null,
      cancelledAt: appt.cancelledAt ? appt.cancelledAt.toISOString() : null,
      cancelReason: appt.cancelReason,
      payments: paymentList,
      history: history.map((entry) => ({
        id: entry.id,
        fromStatus: entry.fromStatus,
        toStatus: entry.toStatus,
        note: entry.note,
        createdAt: entry.createdAt.toISOString(),
      })),
      allowedTransitions: APPOINTMENT_TRANSITIONS[appt.status],
      canReschedule: ['PENDING_PAYMENT', 'PENDING_CONFIRMATION', 'CONFIRMED'].includes(appt.status),
      canCancel: ['PENDING_PAYMENT', 'PENDING_CONFIRMATION', 'CONFIRMED'].includes(appt.status) || (appt.status === 'CHECKED_IN' && actor.role !== 'CUSTOMER'),
    };
  }

  async advanceStatus(actor: AuthUser, id: string, target: string, note: string | undefined, meta: RequestMeta) {
    if (!(target in APPOINTMENT_TRANSITIONS)) {
      throw new BadRequestException({ code: 'INVALID_STATUS', message: `Unknown appointment status "${target}".` });
    }
    const next = target as AppointmentStatus;
    await this.db.transaction(async (tx) => {
      const rows = await tx.select().from(appointments).where(eq(appointments.id, id)).for('update');
      const appt = rows[0];
      if (!appt) throw new NotFoundException({ code: 'APPOINTMENT_NOT_FOUND', message: 'Appointment not found.' });
      if (actor.role === 'STAFF') {
        if (!actor.staffProfileId || appt.staffId !== actor.staffProfileId) throw new ForbiddenException({ code: 'FORBIDDEN', message: 'You can only update your own appointments.' });
      } else if (appt.businessId !== actor.businessId) {
        throw new ForbiddenException({ code: 'FORBIDDEN', message: 'You cannot access this appointment.' });
      }
      if (next === 'CANCELLED') throw new BadRequestException({ code: 'USE_CANCEL_ENDPOINT', message: 'Use the cancel action to cancel an appointment with a reason.' });
      if (next === 'EXPIRED') throw new BadRequestException({ code: 'SYSTEM_ONLY', message: 'Appointments expire automatically when payment is not completed.' });
      if (appt.status === 'PENDING_PAYMENT' && next === 'CONFIRMED') {
        throw new BadRequestException({ code: 'USE_PAYMENT_APPROVAL', message: 'Pending-payment appointments are confirmed by approving the deposit payment.' });
      }
      if (!APPOINTMENT_TRANSITIONS[appt.status].includes(next)) {
        throw new ConflictException({ code: 'INVALID_APPOINTMENT_TRANSITION', message: `Cannot move appointment from ${appt.status} to ${next}.` });
      }
      const now = new Date();
      await tx
        .update(appointments)
        .set({
          status: next,
          ...(next === 'CHECKED_IN' ? { checkedInAt: now } : {}),
          ...(next === 'IN_SERVICE' ? { startedAt: now } : {}),
          ...(next === 'COMPLETED' ? { completedAt: now } : {}),
        })
        .where(eq(appointments.id, id));
      await tx.insert(appointmentStatusHistory).values({
        id: randomUUID(),
        appointmentId: id,
        fromStatus: appt.status,
        toStatus: next,
        note: note || null,
        changedBy: actor.id,
      });
      const messages: Partial<Record<AppointmentStatus, { title: string; message: string }>> = {
        CONFIRMED: { title: 'Appointment confirmed', message: `${appt.serviceName} (${appt.appointmentNumber}) is confirmed.` },
        CHECKED_IN: { title: 'Checked in', message: `You are checked in for ${appt.serviceName}.` },
        IN_SERVICE: { title: 'Treatment started', message: `Your ${appt.serviceName} is now in progress.` },
        COMPLETED: { title: 'Treatment completed', message: `Thank you for visiting SEREIN. ${appt.serviceName} is complete.` },
        NO_SHOW: { title: 'Appointment marked as no-show', message: `${appt.appointmentNumber} was marked as a no-show.` },
      };
      const msg = messages[next];
      if (msg) {
        await this.notifications.create(
          { userId: appt.customerId, type: `APPOINTMENT_${next}`, title: msg.title, message: msg.message, link: `/account/appointments/${appt.id}` },
          tx,
        );
      }
      await this.audit.log(
        {
          actor,
          action: 'appointment.status_updated',
          entityType: 'appointment',
          entityId: id,
          summary: `${appt.appointmentNumber}: ${appt.status} → ${next}`,
          before: { status: appt.status },
          after: { status: next, note: note ?? null },
          meta,
        },
        tx,
      );
    });
    return this.getAppointmentForActor(actor, id);
  }

  async reschedule(actor: AuthUser, id: string, input: { staffId?: string | null; startAt: string }, meta: RequestMeta) {
    const startAt = new Date(input.startAt);
    if (Number.isNaN(startAt.getTime())) throw new BadRequestException({ code: 'INVALID_START', message: 'Invalid appointment start time.' });
    const now = new Date();
    if (startAt.getTime() < now.getTime() + 60_000) throw new BadRequestException({ code: 'SLOT_IN_PAST', message: 'Choose a future time.' });
    const isCustomer = actor.role === 'CUSTOMER';
    await this.db.transaction(async (tx) => {
      const rows = await tx.select().from(appointments).where(eq(appointments.id, id)).for('update');
      const appt = rows[0];
      if (!appt) throw new NotFoundException({ code: 'APPOINTMENT_NOT_FOUND', message: 'Appointment not found.' });
      if (isCustomer) {
        if (appt.customerId !== actor.id) throw new ForbiddenException({ code: 'FORBIDDEN', message: 'You cannot access this appointment.' });
      } else {
        if (actor.role === 'STAFF' || appt.businessId !== actor.businessId) throw new ForbiddenException({ code: 'FORBIDDEN', message: 'You cannot reschedule this appointment.' });
      }
      if (!['PENDING_PAYMENT', 'PENDING_CONFIRMATION', 'CONFIRMED'].includes(appt.status)) {
        throw new ConflictException({ code: 'APPOINTMENT_NOT_RESCHEDULABLE', message: `Appointments in status ${appt.status} cannot be rescheduled.` });
      }
      const targetStaffId = input.staffId || appt.staffId;
      const [targetStaff] = await tx
        .select({ id: staffProfiles.id, userId: staffProfiles.userId, isActive: staffProfiles.isActive, isBookable: staffProfiles.isBookable })
        .from(staffServices)
        .innerJoin(staffProfiles, eq(staffProfiles.id, staffServices.staffId))
        .innerJoin(users, eq(users.id, staffProfiles.userId))
        .where(and(eq(staffProfiles.id, targetStaffId), eq(staffServices.serviceId, appt.serviceId), eq(users.isActive, true)))
        .limit(1);
      if (!targetStaff || !targetStaff.isActive || !targetStaff.isBookable) {
        throw new BadRequestException({ code: 'STAFF_UNAVAILABLE', message: 'The selected staff member does not offer this service.' });
      }
      // Lock the target staff row so the revalidation cannot race with new holds.
      await tx.select({ id: staffProfiles.id }).from(staffProfiles).where(eq(staffProfiles.id, targetStaffId)).for('update');
      const date = DateTime.fromJSDate(startAt).setZone(TZ).toISODate()!;
      const availability = await this.availability({ serviceId: appt.serviceId, date, staffId: targetStaffId }, tx, { excludeAppointmentId: appt.id, now });
      const match = availability.slots.find((slot: { startAt: string }) => new Date(slot.startAt).getTime() === startAt.getTime());
      if (!match) throw new ConflictException({ code: 'SLOT_UNAVAILABLE', message: 'That time is no longer available. Please choose another slot.' });
      const newStart = new Date(match.startAt);
      const newEnd = new Date(newStart.getTime() + appt.durationMinutes * 60_000);
      const newBufferEnd = new Date(newEnd.getTime() + appt.bufferMinutes * 60_000);
      await tx
        .update(appointments)
        .set({ staffId: targetStaffId, startAt: newStart, endAt: newEnd, bufferEndAt: newBufferEnd })
        .where(eq(appointments.id, id));
      await tx.insert(appointmentStatusHistory).values({
        id: randomUUID(),
        appointmentId: id,
        fromStatus: appt.status,
        toStatus: appt.status,
        note: `Rescheduled from ${appt.startAt.toISOString()} to ${newStart.toISOString()}`,
        changedBy: actor.id,
      });
      await this.notifications.create(
        {
          userId: appt.customerId,
          type: 'APPOINTMENT_RESCHEDULED',
          title: 'Appointment rescheduled',
          message: `${appt.serviceName} (${appt.appointmentNumber}) is now scheduled for ${newStart.toISOString()}.`,
          link: `/account/appointments/${appt.id}`,
        },
        tx,
      );
      if (targetStaff.userId !== actor.id) {
        await this.notifications.create(
          { userId: targetStaff.userId, type: 'APPOINTMENT_RESCHEDULED', title: 'Appointment rescheduled', message: `${appt.serviceName} — ${appt.appointmentNumber}`, link: '/staff' },
          tx,
        );
      }
      await this.audit.log(
        { actor, action: 'appointment.rescheduled', entityType: 'appointment', entityId: id, summary: `${appt.appointmentNumber}: ${appt.startAt.toISOString()} → ${newStart.toISOString()}`, before: { startAt: appt.startAt.toISOString(), staffId: appt.staffId }, after: { startAt: newStart.toISOString(), staffId: targetStaffId }, meta },
        tx,
      );
    }, { isolationLevel: 'read committed' });
    return this.getAppointmentForActor(actor, id);
  }

  async cancel(actor: AuthUser, id: string, reason: string | undefined, meta: RequestMeta) {
    const isCustomer = actor.role === 'CUSTOMER';
    const allowCheckedIn = !isCustomer;
    await this.db.transaction(async (tx) => {
      const rows = await tx.select().from(appointments).where(eq(appointments.id, id)).for('update');
      const appt = rows[0];
      if (!appt) throw new NotFoundException({ code: 'APPOINTMENT_NOT_FOUND', message: 'Appointment not found.' });
      if (isCustomer) {
        if (appt.customerId !== actor.id) throw new ForbiddenException({ code: 'FORBIDDEN', message: 'You cannot access this appointment.' });
      } else if (appt.businessId !== actor.businessId) {
        throw new ForbiddenException({ code: 'FORBIDDEN', message: 'You cannot access this appointment.' });
      }
      const allowed = allowCheckedIn ? ['PENDING_PAYMENT', 'PENDING_CONFIRMATION', 'CONFIRMED', 'CHECKED_IN'] : ['PENDING_PAYMENT', 'PENDING_CONFIRMATION', 'CONFIRMED'];
      if (!allowed.includes(appt.status)) {
        throw new ConflictException({ code: 'APPOINTMENT_NOT_CANCELLABLE', message: `Appointments in status ${appt.status} cannot be cancelled.` });
      }
      const now = new Date();
      await tx
        .update(appointments)
        .set({ status: 'CANCELLED', cancelledAt: now, cancelReason: reason || (isCustomer ? 'Cancelled by customer' : 'Cancelled by staff') })
        .where(eq(appointments.id, id));
      await tx.insert(appointmentStatusHistory).values({
        id: randomUUID(),
        appointmentId: id,
        fromStatus: appt.status,
        toStatus: 'CANCELLED',
        note: reason || (isCustomer ? 'Cancelled by customer' : 'Cancelled by staff'),
        changedBy: actor.id,
      });
      const openPayments = await tx.select().from(payments).where(and(eq(payments.appointmentId, id), inArray(payments.status, ['PENDING', 'SUBMITTED'])));
      for (const payment of openPayments) {
        await tx
          .update(payments)
          .set({ status: 'REJECTED', reviewedBy: actor.id, reviewedAt: now, rejectionReason: 'Appointment cancelled before payment approval' })
          .where(eq(payments.id, payment.id));
        await tx.insert(paymentAuditLogs).values({
          id: randomUUID(),
          paymentId: payment.id,
          action: 'REJECTED',
          fromStatus: payment.status,
          toStatus: 'REJECTED',
          actorId: actor.id,
          metadata: { reason: 'Appointment cancelled' },
        });
      }
      if (appt.couponId) {
        await tx.delete(couponRedemptions).where(eq(couponRedemptions.appointmentId, id));
        await tx
          .update(rewardRedemptions)
          .set({ status: 'ACTIVE' })
          .where(and(eq(rewardRedemptions.couponId, appt.couponId), eq(rewardRedemptions.status, 'USED')));
      }
      await this.notifications.create(
        {
          userId: appt.customerId,
          type: 'APPOINTMENT_CANCELLED',
          title: 'Appointment cancelled',
          message: `${appt.serviceName} (${appt.appointmentNumber}) was cancelled.${toMinor(appt.paidAmount) > 0 ? ' Any deposit paid will be refunded by our team.' : ''}`,
          link: `/account/appointments/${appt.id}`,
        },
        tx,
      );
      const [staff] = await tx.select({ userId: staffProfiles.userId }).from(staffProfiles).where(eq(staffProfiles.id, appt.staffId)).limit(1);
      if (staff) {
        await this.notifications.create(
          { userId: staff.userId, type: 'APPOINTMENT_CANCELLED', title: 'Appointment cancelled', message: `${appt.serviceName} — ${appt.appointmentNumber}`, link: '/staff' },
          tx,
        );
      }
      await this.audit.log(
        { actor, action: 'appointment.cancelled', entityType: 'appointment', entityId: id, summary: `${appt.appointmentNumber}: cancelled — ${reason || 'no reason supplied'}`, before: { status: appt.status }, after: { status: 'CANCELLED' }, meta },
        tx,
      );
    });
    return this.getAppointmentForActor(actor, id);
  }
}
