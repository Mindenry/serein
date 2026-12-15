import { Module } from '@nestjs/common';
import { MembershipModule } from '../membership/membership.module';
import { SandboxPaymentProvider } from './payment.provider';
import { PAYMENT_PROVIDER } from './payment.provider';
import { PaymentsAdminController, PaymentsFileController, PaymentsMeController } from './payments.controller';
import { PaymentsService } from './payments.service';

@Module({
  imports: [MembershipModule],
  controllers: [PaymentsMeController, PaymentsFileController, PaymentsAdminController],
  providers: [
    { provide: PAYMENT_PROVIDER, useClass: SandboxPaymentProvider },
    PaymentsService,
  ],
  exports: [PaymentsService],
})
export class PaymentsModule {}
