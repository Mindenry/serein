import { Module } from '@nestjs/common';
import { MembershipModule } from '../membership/membership.module';
import { PaymentsModule } from '../payments/payments.module';
import { PromotionsModule } from '../promotions/promotions.module';
import { BookingAdminController, AppointmentsMeController, BookingController } from './booking.controller';
import { BookingService } from './booking.service';

@Module({
  imports: [PromotionsModule, PaymentsModule, MembershipModule],
  controllers: [BookingController, AppointmentsMeController, BookingAdminController],
  providers: [BookingService],
  exports: [BookingService],
})
export class BookingModule {}
