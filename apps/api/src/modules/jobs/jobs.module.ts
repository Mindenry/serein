import { Module } from '@nestjs/common';
import { BullModule } from '@nestjs/bullmq';
import { MaintenanceModule } from '../maintenance/maintenance.module';
import { JobsScheduler, MaintenanceProcessor, MAINTENANCE_QUEUE } from './jobs.service';

@Module({
  imports: [BullModule.registerQueue({ name: MAINTENANCE_QUEUE }), MaintenanceModule],
  providers: [JobsScheduler, MaintenanceProcessor],
})
export class JobsModule {}
