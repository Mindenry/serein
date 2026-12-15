import { Body, Controller, Get, Headers, Param, ParseUUIDPipe, Patch, Post, Query, Req } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { ApiBearerAuth, ApiHeader, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { z } from 'zod';
import {
  cancelSchema,
  orderCreateSchema,
  orderStatusSchema,
  paginationQuerySchema,
  quoteSchema,
} from '@serein/shared';
import { CurrentUser, OptionalAuth, RequirePermissions, Roles } from '../../common/decorators';
import { requestMeta } from '../../common/request';
import type { AuthUser } from '../../common/types';
import { zodPipe } from '../../common/zod.pipe';
import { OrdersService } from './orders.service';

const meOrderQuery = paginationQuerySchema.extend({
  status: z.enum(['PENDING_PAYMENT', 'PAID', 'PROCESSING', 'READY_FOR_PICKUP', 'SHIPPED', 'COMPLETED', 'CANCELLED', 'REFUNDED']).optional(),
});
const adminOrderQuery = paginationQuerySchema.extend({
  status: z.enum(['PENDING_PAYMENT', 'PAID', 'PROCESSING', 'READY_FOR_PICKUP', 'SHIPPED', 'COMPLETED', 'CANCELLED', 'REFUNDED']).optional(),
  fulfillmentType: z.enum(['DELIVERY', 'PICKUP']).optional(),
  from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
});

@ApiTags('Checkout')
@Controller('checkout')
export class CheckoutController {
  constructor(private readonly orders: OrdersService) {}

  @OptionalAuth()
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  @Post('quote')
  quote(
    @Req() req: Request & { user?: AuthUser },
    @Body(zodPipe(quoteSchema)) body: z.infer<typeof quoteSchema>,
  ) {
    return this.orders.quote(req.user ?? null, body);
  }
}

@ApiTags('Orders · Customer')
@ApiBearerAuth()
@Controller('orders')
export class OrdersController {
  constructor(private readonly orders: OrdersService) {}

  @Roles('CUSTOMER')
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @ApiHeader({ name: 'Idempotency-Key', required: true, description: 'Unique key per checkout attempt (8–100 chars)' })
  @Post()
  create(
    @CurrentUser() user: AuthUser,
    @Body(zodPipe(orderCreateSchema)) body: z.infer<typeof orderCreateSchema>,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Req() req: Request,
  ) {
    return this.orders.createOrder(user, body, (idempotencyKey ?? '').trim(), requestMeta(req));
  }

  @Roles('CUSTOMER')
  @Get()
  list(@CurrentUser() user: AuthUser, @Query(zodPipe(meOrderQuery)) query: z.infer<typeof meOrderQuery>) {
    return this.orders.listMine(user, query);
  }

  @Roles('CUSTOMER')
  @Get(':id')
  get(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.orders.getCustomerOrder(user, id);
  }

  @Roles('CUSTOMER')
  @Post(':id/cancel')
  cancel(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(zodPipe(cancelSchema)) body: z.infer<typeof cancelSchema>,
    @Req() req: Request,
  ) {
    return this.orders.cancelOrder(user, id, body.reason, requestMeta(req));
  }
}

@ApiTags('Admin · Orders')
@ApiBearerAuth()
@Controller('admin/orders')
export class OrdersAdminController {
  constructor(private readonly orders: OrdersService) {}

  @Get()
  @RequirePermissions('orders:read')
  list(@CurrentUser() user: AuthUser, @Query(zodPipe(adminOrderQuery)) query: z.infer<typeof adminOrderQuery>) {
    return this.orders.listAdmin(user, query);
  }

  @Get(':id')
  @RequirePermissions('orders:read')
  get(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.orders.getAdminOrder(user, id);
  }

  @Patch(':id/status')
  @RequirePermissions('orders:write')
  advance(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(zodPipe(orderStatusSchema)) body: z.infer<typeof orderStatusSchema>,
    @Req() req: Request,
  ) {
    return this.orders.advanceStatus(user, id, body.status, body.note, requestMeta(req));
  }

  @Post(':id/cancel')
  @RequirePermissions('orders:write')
  cancel(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(zodPipe(cancelSchema)) body: z.infer<typeof cancelSchema>,
    @Req() req: Request,
  ) {
    return this.orders.cancelOrder(user, id, body.reason, requestMeta(req));
  }
}
