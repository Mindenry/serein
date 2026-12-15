import { BadRequestException, ConflictException, ForbiddenException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { and, asc, desc, eq, inArray } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import * as argon2 from 'argon2';
import { DateTime } from 'luxon';
import { BUSINESS_TIMEZONE, timeToMinutes } from '@serein/shared';
import { DB } from '../../db/client';
import type { Database } from '../../db/client';
import {
  branches,
  services,
  staffBreaks,
  staffProfiles,
  staffSchedules,
  staffServices,
  staffTimeOff,
  users,
} from '../../db/schema';
import type { AuthUser, RequestMeta } from '../../common/types';
import { AuditService } from '../audit/audit.service';
import { BookingService } from '../booking/booking.service';
import { NotificationsService } from '../notifications/notifications.service';

@Injectable()
export class StaffService {
  constructor(
    @Inject(DB) private readonly db: Database,
    private readonly audit: AuditService,
    private readonly booking: BookingService,
    private readonly notifications: NotificationsService,
  ) {}

  // ── Admin: staff profiles ────────────────────────────────────────────────
  async list(actor: AuthUser) {
    const rows = await this.db
      .select({
        id: staffProfiles.id,
        userId: staffProfiles.userId,
        displayName: staffProfiles.displayName,
        title: staffProfiles.title,
        bio: staffProfiles.bio,
        specialties: staffProfiles.specialties,
        color: staffProfiles.color,
        isBookable: staffProfiles.isBookable,
        isActive: staffProfiles.isActive,
        email: users.email,
        phone: users.phone,
        userActive: users.isActive,
      })
      .from(staffProfiles)
      .innerJoin(users, eq(users.id, staffProfiles.userId))
      .where(and(eq(staffProfiles.businessId, actor.businessId), eq(users.role, 'STAFF')))
      .orderBy(asc(staffProfiles.displayName));
    const assignments = await this.db
      .select({ staffId: staffServices.staffId, serviceId: staffServices.serviceId })
      .from(staffServices)
      .innerJoin(staffProfiles, eq(staffProfiles.id, staffServices.staffId))
      .where(eq(staffProfiles.businessId, actor.businessId));
    return rows.map((row) => ({
      ...row,
      isActive: row.isActive && row.userActive,
      serviceIds: assignments.filter((item) => item.staffId === row.id).map((item) => item.serviceId),
    }));
  }

  async get(actor: AuthUser, id: string) {
    const [row] = await this.db
      .select({
        staff: staffProfiles,
        email: users.email,
        phone: users.phone,
        userActive: users.isActive,
      })
      .from(staffProfiles)
      .innerJoin(users, eq(users.id, staffProfiles.userId))
      .where(and(eq(staffProfiles.id, id), eq(staffProfiles.businessId, actor.businessId)))
      .limit(1);
    if (!row) throw new NotFoundException({ code: 'STAFF_NOT_FOUND', message: 'Staff member not found.' });
    const [schedules, breaks, timeOff, assigned] = await Promise.all([
      this.db.select().from(staffSchedules).where(eq(staffSchedules.staffId, id)).orderBy(asc(staffSchedules.dayOfWeek), asc(staffSchedules.startTime)),
      this.db.select().from(staffBreaks).where(eq(staffBreaks.staffId, id)).orderBy(asc(staffBreaks.dayOfWeek), asc(staffBreaks.startTime)),
      this.db.select().from(staffTimeOff).where(eq(staffTimeOff.staffId, id)).orderBy(desc(staffTimeOff.startAt)).limit(30),
      this.db.select({ serviceId: staffServices.serviceId }).from(staffServices).where(eq(staffServices.staffId, id)),
    ]);
    return {
      ...row.staff,
      email: row.email,
      phone: row.phone,
      userActive: row.userActive,
      serviceIds: assigned.map((item) => item.serviceId),
      schedules: schedules.map((item) => ({ ...item, startTime: item.startTime.slice(0, 5), endTime: item.endTime.slice(0, 5) })),
      breaks: breaks.map((item) => ({ ...item, startTime: item.startTime.slice(0, 5), endTime: item.endTime.slice(0, 5) })),
      timeOff: timeOff.map((item) => this.mapTimeOff(item)),
    };
  }

  async create(actor: AuthUser, input: Record<string, any>, meta: RequestMeta) {
    const email = String(input.email).toLowerCase();
    const [existing] = await this.db.select({ id: users.id }).from(users).where(eq(users.email, email)).limit(1);
    if (existing) throw new ConflictException({ code: 'EMAIL_IN_USE', message: 'An account with this email already exists.' });
    const [branch] = await this.db
      .select({ id: branches.id })
      .from(branches)
      .where(and(eq(branches.businessId, actor.businessId), branchRef(actor)))
      .limit(1);
    if (!branch) throw new ConflictException({ code: 'BRANCH_NOT_FOUND', message: 'No active branch is configured.' });
    const serviceIds: string[] = [...new Set<string>(input.serviceIds ?? [])];
    await this.assertServices(actor.businessId, serviceIds);
    const passwordHash = await argon2.hash(input.password, { type: argon2.argon2id, memoryCost: 19456, timeCost: 2, parallelism: 1 });
    const userId = randomUUID();
    const staffId = randomUUID();
    await this.db.transaction(async (tx) => {
      await tx.insert(users).values({
        id: userId,
        businessId: actor.businessId,
        branchId: branch.id,
        email,
        passwordHash,
        fullName: input.fullName,
        phone: input.phone || null,
        role: 'STAFF',
      });
      await tx.insert(staffProfiles).values({
        id: staffId,
        userId,
        businessId: actor.businessId,
        branchId: branch.id,
        displayName: input.fullName,
        title: input.title,
        bio: input.bio || null,
        specialties: input.specialties ?? [],
        color: input.color ?? '#294C3D',
        isBookable: input.isBookable ?? true,
        isActive: true,
      });
      if (serviceIds.length) {
        await tx.insert(staffServices).values(serviceIds.map((serviceId) => ({ staffId, serviceId })));
      }
      // Sensible default rota so new staff are immediately bookable; editable under Schedules.
      const defaultDays = [1, 2, 3, 4, 5, 6];
      await tx.insert(staffSchedules).values(
        defaultDays.map((dayOfWeek) => ({ id: randomUUID(), staffId, dayOfWeek, startTime: '10:00:00', endTime: '19:00:00', isActive: true })),
      );
      await tx.insert(staffBreaks).values(
        defaultDays.map((dayOfWeek) => ({ id: randomUUID(), staffId, dayOfWeek, startTime: '13:00:00', endTime: '14:00:00', label: 'Break' })),
      );
      await this.audit.log(
        { actor, action: 'staff.created', entityType: 'staff_profile', entityId: staffId, summary: `${input.fullName} (${input.title}) — ${email}`, after: { title: input.title, serviceIds }, meta },
        tx,
      );
    });
    return this.get(actor, staffId);
  }

  async update(actor: AuthUser, id: string, input: Record<string, any>, meta: RequestMeta) {
    const [existing] = await this.db
      .select({ staff: staffProfiles, userId: users.id, fullName: users.fullName })
      .from(staffProfiles)
      .innerJoin(users, eq(users.id, staffProfiles.userId))
      .where(and(eq(staffProfiles.id, id), eq(staffProfiles.businessId, actor.businessId)))
      .limit(1);
    if (!existing) throw new NotFoundException({ code: 'STAFF_NOT_FOUND', message: 'Staff member not found.' });
    const serviceIds: string[] | undefined = input.serviceIds ? [...new Set<string>(input.serviceIds)] : undefined;
    if (serviceIds) await this.assertServices(actor.businessId, serviceIds);
    await this.db.transaction(async (tx) => {
      if (input.fullName !== undefined || input.phone !== undefined) {
        await tx
          .update(users)
          .set({
            ...(input.fullName !== undefined ? { fullName: input.fullName } : {}),
            ...(input.phone !== undefined ? { phone: input.phone || null } : {}),
          })
          .where(eq(users.id, existing.userId));
      }
      await tx
        .update(staffProfiles)
        .set({
          ...(input.fullName !== undefined ? { displayName: input.fullName } : {}),
          ...(input.title !== undefined ? { title: input.title } : {}),
          ...(input.bio !== undefined ? { bio: input.bio || null } : {}),
          ...(input.specialties !== undefined ? { specialties: input.specialties } : {}),
          ...(input.color !== undefined ? { color: input.color } : {}),
          ...(input.isBookable !== undefined ? { isBookable: input.isBookable } : {}),
          ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
        })
        .where(eq(staffProfiles.id, id));
      if (serviceIds) {
        await tx.delete(staffServices).where(eq(staffServices.staffId, id));
        if (serviceIds.length) await tx.insert(staffServices).values(serviceIds.map((serviceId) => ({ staffId: id, serviceId })));
      }
      await this.audit.log(
        { actor, action: 'staff.updated', entityType: 'staff_profile', entityId: id, summary: `${input.fullName ?? existing.staff.displayName}`, before: { title: existing.staff.title, isActive: existing.staff.isActive, isBookable: existing.staff.isBookable }, after: input, meta },
        tx,
      );
    });
    return this.get(actor, id);
  }

  // ── Admin: schedules & breaks ────────────────────────────────────────────
  async setSchedule(actor: AuthUser, staffId: string, input: { schedules: any[]; breaks: any[] }, meta: RequestMeta) {
    const [staff] = await this.db
      .select({ id: staffProfiles.id, displayName: staffProfiles.displayName, userId: staffProfiles.userId })
      .from(staffProfiles)
      .where(and(eq(staffProfiles.id, staffId), eq(staffProfiles.businessId, actor.businessId)))
      .limit(1);
    if (!staff) throw new NotFoundException({ code: 'STAFF_NOT_FOUND', message: 'Staff member not found.' });
    for (const entry of [...input.schedules, ...input.breaks]) {
      if (timeToMinutes(entry.startTime) >= timeToMinutes(entry.endTime)) {
        throw new BadRequestException({ code: 'INVALID_TIME_RANGE', message: 'Each schedule or break must end after it starts.' });
      }
    }
    await this.db.transaction(async (tx) => {
      await tx.select({ id: staffProfiles.id }).from(staffProfiles).where(eq(staffProfiles.id, staffId)).for('update');
      await tx.delete(staffSchedules).where(eq(staffSchedules.staffId, staffId));
      await tx.delete(staffBreaks).where(eq(staffBreaks.staffId, staffId));
      if (input.schedules.length) {
        await tx.insert(staffSchedules).values(
          input.schedules.map((entry) => ({
            id: randomUUID(),
            staffId,
            dayOfWeek: entry.dayOfWeek,
            startTime: normalizeTime(entry.startTime),
            endTime: normalizeTime(entry.endTime),
            isActive: entry.isActive ?? true,
          })),
        );
      }
      if (input.breaks.length) {
        await tx.insert(staffBreaks).values(
          input.breaks.map((entry) => ({
            id: randomUUID(),
            staffId,
            dayOfWeek: entry.dayOfWeek,
            startTime: normalizeTime(entry.startTime),
            endTime: normalizeTime(entry.endTime),
            label: entry.label || 'Break',
          })),
        );
      }
      await this.audit.log(
        { actor, action: 'staff.schedule_updated', entityType: 'staff_profile', entityId: staffId, summary: `${staff.displayName}: ${input.schedules.length} working window(s), ${input.breaks.length} break(s)`, meta },
        tx,
      );
      await this.notifications.create(
        { userId: staff.userId, type: 'SCHEDULE_UPDATED', title: 'Your rota was updated', message: 'A manager updated your weekly schedule. Please review your rota.', link: '/staff' },
        tx,
      );
    });
    return this.get(actor, staffId);
  }

  // ── Admin: time off / blocked time ───────────────────────────────────────
  async listTimeOff(actor: AuthUser, query: { status?: string; staffId?: string }) {
    const conditions = [eq(staffProfiles.businessId, actor.businessId)];
    if (query.status) conditions.push(eq(staffTimeOff.status, query.status as 'PENDING' | 'APPROVED' | 'REJECTED'));
    if (query.staffId) conditions.push(eq(staffTimeOff.staffId, query.staffId));
    const rows = await this.db
      .select({ timeOff: staffTimeOff, staffName: staffProfiles.displayName })
      .from(staffTimeOff)
      .innerJoin(staffProfiles, eq(staffProfiles.id, staffTimeOff.staffId))
      .where(and(...conditions))
      .orderBy(desc(staffTimeOff.startAt))
      .limit(200);
    return rows.map(({ timeOff, staffName }) => ({ ...this.mapTimeOff(timeOff), staffName }));
  }

  private mapTimeOff(row: typeof staffTimeOff.$inferSelect) {
    return {
      id: row.id,
      staffId: row.staffId,
      startAt: row.startAt.toISOString(),
      endAt: row.endAt.toISOString(),
      type: row.type,
      status: row.status,
      reason: row.reason,
      reviewNote: row.reviewNote,
      createdAt: row.createdAt.toISOString(),
    };
  }

  async createTimeOff(actor: AuthUser, staffId: string, input: { startAt: string; endAt: string; type: 'LEAVE' | 'BLOCKED' | 'TRAINING'; reason: string }, meta: RequestMeta) {
    const [staff] = await this.db
      .select({ id: staffProfiles.id, userId: staffProfiles.userId, displayName: staffProfiles.displayName })
      .from(staffProfiles)
      .where(and(eq(staffProfiles.id, staffId), eq(staffProfiles.businessId, actor.businessId)))
      .limit(1);
    if (!staff) throw new NotFoundException({ code: 'STAFF_NOT_FOUND', message: 'Staff member not found.' });
    const startAt = new Date(input.startAt);
    const endAt = new Date(input.endAt);
    if (endAt <= startAt) throw new BadRequestException({ code: 'INVALID_TIME_RANGE', message: 'End must be after start.' });
    const id = randomUUID();
    await this.db.transaction(async (tx) => {
      // Same staff-row mutex used by holds/bookings: blocks new bookings that would overlap.
      await tx.select({ id: staffProfiles.id }).from(staffProfiles).where(eq(staffProfiles.id, staffId)).for('update');
      await tx.insert(staffTimeOff).values({
        id,
        staffId,
        startAt,
        endAt,
        type: input.type,
        status: 'APPROVED',
        reason: input.reason,
        reviewedBy: actor.id,
        reviewedAt: new Date(),
      });
      await this.notifications.create(
        { userId: staff.userId, type: 'TIME_OFF_ADDED', title: 'Calendar block added', message: `${input.type}: ${input.reason}`, link: '/staff' },
        tx,
      );
      await this.audit.log(
        { actor, action: 'staff.time_off_created', entityType: 'staff_time_off', entityId: id, summary: `${staff.displayName}: ${input.type} ${startAt.toISOString()} → ${endAt.toISOString()}`, meta },
        tx,
      );
    });
    return this.listTimeOff(actor, { staffId }).then((rows) => rows.find((row) => row.id === id));
  }

  async decideTimeOff(actor: AuthUser, id: string, input: { status: 'APPROVED' | 'REJECTED'; note?: string }, meta: RequestMeta) {
    await this.db.transaction(async (tx) => {
      const rows = await tx
        .select({ timeOff: staffTimeOff, staffName: staffProfiles.displayName, userId: staffProfiles.userId, businessId: staffProfiles.businessId })
        .from(staffTimeOff)
        .innerJoin(staffProfiles, eq(staffProfiles.id, staffTimeOff.staffId))
        .where(eq(staffTimeOff.id, id))
        .for('update');
      const row = rows[0];
      if (!row || row.businessId !== actor.businessId) throw new NotFoundException({ code: 'TIME_OFF_NOT_FOUND', message: 'Time-off request not found.' });
      if (row.timeOff.status !== 'PENDING') throw new ConflictException({ code: 'ALREADY_DECIDED', message: 'This request has already been decided.' });
      await tx.select({ id: staffProfiles.id }).from(staffProfiles).where(eq(staffProfiles.id, row.timeOff.staffId)).for('update');
      await tx
        .update(staffTimeOff)
        .set({ status: input.status, reviewNote: input.note || null, reviewedBy: actor.id, reviewedAt: new Date() })
        .where(eq(staffTimeOff.id, id));
      await this.notifications.create(
        {
          userId: row.userId,
          type: 'TIME_OFF_DECISION',
          title: input.status === 'APPROVED' ? 'Leave request approved' : 'Leave request rejected',
          message: `${row.timeOff.type} ${row.timeOff.startAt.toISOString().slice(0, 10)}: ${input.note || input.status.toLowerCase()}`,
          link: '/staff',
        },
        tx,
      );
      await this.audit.log(
        { actor, action: 'staff.time_off_decided', entityType: 'staff_time_off', entityId: id, summary: `${row.staffName}: ${input.status} — ${row.timeOff.reason}`, before: { status: 'PENDING' }, after: { status: input.status, note: input.note ?? null }, meta },
        tx,
      );
    });
    return { ok: true, id, status: input.status };
  }

  // ── Staff portal ─────────────────────────────────────────────────────────
  private async requireStaffProfile(user: AuthUser) {
    if (user.role !== 'STAFF' || !user.staffProfileId) {
      throw new ForbiddenException({ code: 'STAFF_ONLY', message: 'This area is for staff members.' });
    }
    const [staff] = await this.db
      .select({ staff: staffProfiles, email: users.email, phone: users.phone })
      .from(staffProfiles)
      .innerJoin(users, eq(users.id, staffProfiles.userId))
      .where(eq(staffProfiles.id, user.staffProfileId))
      .limit(1);
    if (!staff) throw new NotFoundException({ code: 'STAFF_NOT_FOUND', message: 'Staff profile not found.' });
    return staff;
  }

  async myProfile(user: AuthUser) {
    const { staff, email, phone } = await this.requireStaffProfile(user);
    const [schedules, breaks, servicesRows, timeOff] = await Promise.all([
      this.db.select().from(staffSchedules).where(eq(staffSchedules.staffId, staff.id)).orderBy(asc(staffSchedules.dayOfWeek)),
      this.db.select().from(staffBreaks).where(eq(staffBreaks.staffId, staff.id)).orderBy(asc(staffBreaks.dayOfWeek)),
      this.db
        .select({ id: services.id, name: services.name, durationMinutes: services.durationMinutes })
        .from(staffServices)
        .innerJoin(services, eq(services.id, staffServices.serviceId))
        .where(eq(staffServices.staffId, staff.id)),
      this.db.select().from(staffTimeOff).where(eq(staffTimeOff.staffId, staff.id)).orderBy(desc(staffTimeOff.startAt)).limit(30),
    ]);
    return {
      ...staff,
      email,
      phone,
      schedules: schedules.map((item) => ({ ...item, startTime: item.startTime.slice(0, 5), endTime: item.endTime.slice(0, 5) })),
      breaks: breaks.map((item) => ({ ...item, startTime: item.startTime.slice(0, 5), endTime: item.endTime.slice(0, 5) })),
      services: servicesRows,
      timeOff: timeOff.map((item) => this.mapTimeOff(item)),
    };
  }

  async requestTimeOff(user: AuthUser, input: { startAt: string; endAt: string; type: 'LEAVE' | 'BLOCKED' | 'TRAINING'; reason: string }, meta: RequestMeta) {
    const { staff } = await this.requireStaffProfile(user);
    const startAt = new Date(input.startAt);
    const endAt = new Date(input.endAt);
    if (endAt <= startAt) throw new BadRequestException({ code: 'INVALID_TIME_RANGE', message: 'End must be after start.' });
    const id = randomUUID();
    await this.db.transaction(async (tx) => {
      await tx.insert(staffTimeOff).values({ id, staffId: staff.id, startAt, endAt, type: input.type, status: 'PENDING', reason: input.reason });
      const managers = await tx
        .select({ id: users.id })
        .from(users)
        .where(and(eq(users.businessId, staff.businessId), inArray(users.role, ['OWNER', 'MANAGER', 'SUPER_ADMIN']), eq(users.isActive, true)));
      for (const manager of managers) {
        await this.notifications.create(
          { userId: manager.id, type: 'TIME_OFF_REQUEST', title: 'New leave request', message: `${staff.displayName}: ${input.type} ${startAt.toISOString().slice(0, 10)} — ${input.reason}`, link: '/admin/schedules' },
          tx,
        );
      }
      await this.audit.log(
        { actor: user, action: 'staff.time_off_requested', entityType: 'staff_time_off', entityId: id, summary: `${staff.displayName}: ${input.type} ${startAt.toISOString()} → ${endAt.toISOString()}`, meta },
        tx,
      );
    });
    return this.myProfile(user).then((profile) => profile.timeOff.find((item) => item.id === id));
  }

  async myCalendar(user: AuthUser, from: string, to: string) {
    await this.requireStaffProfile(user);
    const result = await this.booking.listAppointments(user, { page: 1, limit: 200, from, to });
    return result.items;
  }

  async myAppointment(user: AuthUser, id: string) {
    await this.requireStaffProfile(user);
    return this.booking.getAppointmentForActor(user, id);
  }

  async updateAppointmentStatus(user: AuthUser, id: string, status: string, note: string | undefined, meta: RequestMeta) {
    await this.requireStaffProfile(user);
    return this.booking.advanceStatus(user, id, status, note, meta);
  }

  async myOverview(user: AuthUser, date?: string) {
    await this.requireStaffProfile(user);
    const day = date && /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : DateTime.now().setZone(BUSINESS_TIMEZONE).toISODate()!;
    const today = await this.booking.listAppointments(user, { page: 1, limit: 100, date: day });
    const upcoming = await this.booking.listAppointments(user, { page: 1, limit: 5, from: day });
    const upcomingFuture = upcoming.items.filter((item) => new Date(item.startAt).getTime() >= Date.now() && item.status !== 'COMPLETED' && item.status !== 'CANCELLED' && item.status !== 'NO_SHOW' && item.status !== 'EXPIRED');
    return {
      date: day,
      today: today.items,
      counts: {
        today: today.items.length,
        checkedIn: today.items.filter((item) => item.status === 'CHECKED_IN').length,
        inService: today.items.filter((item) => item.status === 'IN_SERVICE').length,
        completed: today.items.filter((item) => item.status === 'COMPLETED').length,
        upcoming: today.items.filter((item) => ['PENDING_PAYMENT', 'PENDING_CONFIRMATION', 'CONFIRMED'].includes(item.status) && new Date(item.startAt).getTime() > Date.now()).length,
      },
      next: upcomingFuture[0] ?? null,
    };
  }

  private async assertServices(businessId: string, serviceIds: string[]) {
    if (serviceIds.length === 0) return;
    const found = await this.db
      .select({ id: services.id })
      .from(services)
      .where(and(eq(services.businessId, businessId), inArray(services.id, serviceIds)));
    if (found.length !== serviceIds.length) {
      throw new BadRequestException({ code: 'SERVICE_NOT_FOUND', message: 'One or more selected services do not exist.' });
    }
  }
}

function normalizeTime(value: string): string {
  return value.length === 5 ? `${value}:00` : value;
}

function branchRef(actor: AuthUser) {
  if (actor.branchId) return eq(branches.id, actor.branchId);
  return eq(branches.isActive, true);
}
