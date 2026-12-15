import { Inject, Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectQueue, OnWorkerEvent, Processor, WorkerHost } from '@nestjs/bullmq';
import { Queue, Job } from 'bullmq';
import { and, eq, gt, isNull, lt } from 'drizzle-orm';
import { DB } from '../../db/client';
import type { Database } from '../../db/client';
import { appointments } from '../../db/schema';
import { BookingService } from '../booking/booking.service';
import { MembershipService } from '../membership/membership.service';
import { NotificationsService } from '../notifications/notifications.service';

export const MAINTENANCE_QUEUE = 'maintenance';

@Injectable()
export class JobsScheduler implements OnModuleInit {
  private readonly logger = new Logger(JobsScheduler.name);

  constructor(
    @InjectQueue(MAINTENANCE_QUEUE) private readonly queue: Queue,
    private readonly config: ConfigService,
  ) {
    this.queue.on('error', (error) => {
      this.logger.warn(JSON.stringify({ event: 'queue.error', error: error.message }));
    });
  }

  async onModuleInit(): Promise<void> {
    if (this.config.get('ENABLE_JOBS') === false) {
      this.logger.log(JSON.stringify({ event: 'jobs.disabled', reason: 'ENABLE_JOBS=false' }));
      return;
    }
    try {
      await this.queue.add('cleanup-holds', {}, { repeat: { every: 60_000 }, removeOnComplete: 20, removeOnFail: 50 });
      await this.queue.add('expire-pending-appointments', {}, { repeat: { every: 60_000 }, removeOnComplete: 20, removeOnFail: 50 });
      await this.queue.add('appointment-reminders', {}, { repeat: { every: 15 * 60_000 }, removeOnComplete: 20, removeOnFail: 50 });
      await this.queue.add('expire-loyalty', {}, { repeat: { every: 24 * 3_600_000 }, removeOnComplete: 20, removeOnFail: 50 });
      this.logger.log(JSON.stringify({ event: 'jobs.scheduled', queues: ['cleanup-holds', 'expire-pending-appointments', 'appointment-reminders', 'expire-loyalty'] }));
    } catch (error) {
      // Degraded mode: API stays online, the scheduler restarts on next boot.
      this.logger.error(JSON.stringify({ event: 'jobs.schedule_failed', error: (error as Error).message }));
    }
  }
}

@Processor(MAINTENANCE_QUEUE)
export class MaintenanceProcessor extends WorkerHost {
  private readonly logger = new Logger(MaintenanceProcessor.name);

  constructor(
    @Inject(DB) private readonly db: Database,
    private readonly booking: BookingService,
    private readonly membership: MembershipService,
    private readonly notifications: NotificationsService,
  ) {
    super();
  }

  @OnWorkerEvent('error')
  onWorkerError(error: Error): void {
    this.logger.warn(JSON.stringify({ event: 'worker.error', error: error.message }));
  }

  @OnWorkerEvent('failed')
  onWorkerFailed(job: Job | undefined, error: Error): void {
    this.logger.error(JSON.stringify({ event: 'job.failed', job: job?.name ?? 'unknown', error: error.message }));
  }

  async process(job: Job): Promise<Record<string, unknown>> {
    const started = Date.now();
    let result: Record<string, unknown>;
    switch (job.name) {
      case 'cleanup-holds': {
        result = { expiredHolds: await this.booking.cleanupExpiredHolds() };
        break;
      }
      case 'expire-pending-appointments': {
        result = { expiredAppointments: await this.booking.expirePendingAppointments() };
        break;
      }
      case 'expire-loyalty': {
        result = { ...(await this.membership.expirePoints()) };
        break;
      }
      case 'appointment-reminders': {
        result = { remindersSent: await this.sendAppointmentReminders() };
        break;
      }
      default:
        throw new Error(`Unknown maintenance job: ${job.name}`);
    }
    this.logger.log(JSON.stringify({ event: 'job.completed', job: job.name, durationMs: Date.now() - started, ...result }));
    return result;
  }

  private async sendAppointmentReminders(): Promise<number> {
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
      if (claimed[0].affectedRows !== 1) continue;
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
}
