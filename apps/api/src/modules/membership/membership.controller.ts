import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { paginationQuerySchema, pointsAdjustSchema, rewardRedeemSchema, rewardSchema } from '@serein/shared';
import { CurrentUser, RequirePermissions, Roles } from '../../common/decorators';
import { requestMeta } from '../../common/request';
import type { AuthUser } from '../../common/types';
import { zodPipe } from '../../common/zod.pipe';
import { MembershipService } from './membership.service';
import type { Request } from 'express';

@ApiTags('Membership')
@ApiBearerAuth()
@Controller('me')
export class MembershipMeController {
  constructor(private readonly membership: MembershipService) {}

  @Roles('CUSTOMER')
  @Get('membership')
  summary(@CurrentUser() user: AuthUser) {
    return this.membership.summary(user.id);
  }

  @Roles('CUSTOMER')
  @Get('rewards')
  rewards(@CurrentUser() user: AuthUser) {
    return this.membership.listRewardsForCustomer(user.id);
  }

  @Roles('CUSTOMER')
  @Post('rewards/redeem')
  redeem(@CurrentUser() user: AuthUser, @Body(zodPipe(rewardRedeemSchema)) body: z.infer<typeof rewardRedeemSchema>, @Req() req: Request) {
    return this.membership.redeemReward(user, body.rewardId, requestMeta(req));
  }
}

@ApiTags('Admin · Membership')
@ApiBearerAuth()
@Controller('admin')
export class MembershipAdminController {
  constructor(private readonly membership: MembershipService) {}

  @Get('members')
  @RequirePermissions('membership:read')
  members(@CurrentUser() user: AuthUser, @Query(zodPipe(paginationQuerySchema)) query: z.infer<typeof paginationQuerySchema>) {
    return this.membership.listMembers(user, query);
  }

  @Post('members/:customerId/adjust-points')
  @RequirePermissions('membership:write')
  adjust(
    @CurrentUser() user: AuthUser,
    @Param('customerId', ParseUUIDPipe) customerId: string,
    @Body(zodPipe(pointsAdjustSchema)) body: z.infer<typeof pointsAdjustSchema>,
    @Req() req: Request,
  ) {
    return this.membership.adjustPoints(user, customerId, body, requestMeta(req));
  }

  @Get('rewards')
  @RequirePermissions('membership:read')
  rewards(@CurrentUser() user: AuthUser) {
    return this.membership.listRewardsAdmin(user);
  }

  @Post('rewards')
  @RequirePermissions('membership:write')
  createReward(@CurrentUser() user: AuthUser, @Body(zodPipe(rewardSchema)) body: Record<string, any>, @Req() req: Request) {
    return this.membership.createReward(user, body, requestMeta(req));
  }

  @Patch('rewards/:id')
  @RequirePermissions('membership:write')
  updateReward(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body(zodPipe(rewardSchema.partial())) body: Record<string, any>, @Req() req: Request) {
    return this.membership.updateReward(user, id, body, requestMeta(req));
  }
}
