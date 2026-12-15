import { Module } from '@nestjs/common';
import { MembershipAdminController, MembershipMeController } from './membership.controller';
import { MembershipService } from './membership.service';

@Module({
  controllers: [MembershipMeController, MembershipAdminController],
  providers: [MembershipService],
  exports: [MembershipService],
})
export class MembershipModule {}
