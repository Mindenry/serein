import { Module } from '@nestjs/common';
import { BookingModule } from '../booking/booking.module';
import { SchedulesAdminController, StaffAdminController, StaffPortalController } from './staff.controller';
import { StaffService } from './staff.service';

@Module({
  imports: [BookingModule],
  controllers: [StaffAdminController, SchedulesAdminController, StaffPortalController],
  providers: [StaffService],
  exports: [StaffService],
})
export class StaffModule {}
