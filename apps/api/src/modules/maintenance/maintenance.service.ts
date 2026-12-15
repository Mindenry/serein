import { Inject, Injectable, Logger } from '@nestjs/common';
import { and, eq, gt, isNull, lt } from 'drizzle-orm';
import { DB } from '../../db/client';
import type { Database } from '../../db/client';
import { appointments } from '../../db/schema';
import { BookingService } from '../booking/booking.service';
import { MembershipService } from '../membership/membership.service';
import { NotificationsService } from '../notifications/notifications.service';

export interface MaintenanceSummary {
  expiredHolds: number;
  expiredAppointments: number;
  remindersSent: number;
  expiredPoints: Record<string, unknown>;
  durationMs: number;
}

@Injectable()
export class MaintenanceService {
  private readonly logger = new Logger(MaintenanceService.name);

  constructor(
    @Inject(DB) private readonly db: Database,
    private readonly booking: BookingService,
    private readonly membership: MembershipService,
    private readonly notifications: NotificationsService,
  ) {}

  async cleanupHolds(): Promise<number> {
    return this.booking.cleanupExpiredHolds();
  }

  async expirePendingAppointments(): Promise<number> {
    return this.booking.expirePendingAppointments();
  }

  async expireLoyalty(): Promise<Record<string, unknown>> {
    return this.membership.expirePoints();
  }

  async sendAppointmentReminders(): Promise<number> {
    const now = Date.now();
    const from = new Date(now + 23 * 3_600_000);
    const to = new Date(now + 25 * 3_600_000);
    const due = await this.db
      .select()
      .from(appointments)
      .where(and(eq(appointments.status, 'CONFIRMED'), gt(appointments.startAt, from), lt(appointments.startAt, to), isNull(appointments.reminderSentAt)));
    let sent = 0;
    for (const appt of due) {
      const claimed = await this.db
        .update(appointments)
        .set({ reminderSentAt: new Date() })
        .where(and(eq(appointments.id, appt.id), isNull(appointments.reminderSentAt)));
      if ((claimed.rowCount ?? 0) !== 1) continue;
      await this.notifications.create({
        userId: appt.customerId,
        type: 'APPOINTMENT_REMINDER',
        title: 'Appointment reminder',
        message: `${appt.serviceName} (${appt.appointmentNumber}) is coming up on ${appt.startAt.toISOString()}.`,
        link: `/account/appointments/${appt.id}`,
      });
      sent += 1;
    }
    return sent;
  }

  async runAll(): Promise<MaintenanceSummary> {
    const started = Date.now();
    const expiredHolds = await this.cleanupHolds();
    const expiredAppointments = await this.expirePendingAppointments();
    const remindersSent = await this.sendAppointmentReminders();
    const expiredPoints = await this.expireLoyalty();
    const summary: MaintenanceSummary = {
      expiredHolds,
      expiredAppointments,
      remindersSent,
      expiredPoints,
      durationMs: Date.now() - started,
    };
    this.logger.log(JSON.stringify({ event: 'maintenance.completed', ...summary }));
    return summary;
  }
}
