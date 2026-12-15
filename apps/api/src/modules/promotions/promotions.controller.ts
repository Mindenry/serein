import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { couponSchema, couponUpdateSchema, paginationQuerySchema } from '@serein/shared';
import { CurrentUser, RequirePermissions } from '../../common/decorators';
import { requestMeta } from '../../common/request';
import type { AuthUser } from '../../common/types';
import { zodPipe } from '../../common/zod.pipe';
import { PromotionsService } from './promotions.service';
import type { Request } from 'express';

const couponQuery = paginationQuerySchema.extend({
  status: z.enum(['active', 'inactive', 'expired']).optional(),
});

@ApiTags('Admin · Promotions')
@ApiBearerAuth()
@Controller('admin/coupons')
export class PromotionsController {
  constructor(private readonly promotions: PromotionsService) {}

  @Get()
  @RequirePermissions('promotions:read')
  list(@CurrentUser() user: AuthUser, @Query(zodPipe(couponQuery)) query: z.infer<typeof couponQuery>) {
    return this.promotions.list(user, query);
  }

  @Post()
  @RequirePermissions('promotions:write')
  create(@CurrentUser() user: AuthUser, @Body(zodPipe(couponSchema)) body: Record<string, any>, @Req() req: Request) {
    return this.promotions.create(user, body, requestMeta(req));
  }

  @Patch(':id')
  @RequirePermissions('promotions:write')
  update(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(zodPipe(couponUpdateSchema)) body: Record<string, any>,
    @Req() req: Request,
  ) {
    return this.promotions.update(user, id, body, requestMeta(req));
  }
}
