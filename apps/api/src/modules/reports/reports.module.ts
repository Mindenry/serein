import { Module } from '@nestjs/common';
import { DashboardService } from './dashboard.service';
import { ReportsController } from './reports.controller';
import { ReportsService } from './reports.service';

@Module({
  controllers: [ReportsController],
  providers: [DashboardService, ReportsService],
  exports: [ReportsService],
})
export class ReportsModule {}
