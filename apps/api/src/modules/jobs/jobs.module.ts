import { Module } from '@nestjs/common';
import { BullModule } from '@nestjs/bullmq';
import { BookingModule } from '../booking/booking.module';
import { MembershipModule } from '../membership/membership.module';
import { JobsScheduler, MaintenanceProcessor, MAINTENANCE_QUEUE } from './jobs.service';

@Module({
  imports: [BullModule.registerQueue({ name: MAINTENANCE_QUEUE }), BookingModule, MembershipModule],
  providers: [JobsScheduler, MaintenanceProcessor],
})
export class JobsModule {}
