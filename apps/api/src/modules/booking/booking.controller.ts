import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query, Req } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { z } from 'zod';
import {
  appointmentCreateSchema,
  appointmentStatusSchema,
  availabilityQuerySchema,
  bookingQuoteSchema,
  cancelSchema,
  holdCreateSchema,
  paginationQuerySchema,
  rescheduleSchema,
} from '@serein/shared';
import { CurrentUser, OptionalAuth, Public, RequirePermissions, Roles } from '../../common/decorators';
import { requestMeta } from '../../common/request';
import type { AuthUser } from '../../common/types';
import { zodPipe } from '../../common/zod.pipe';
import { BookingService } from './booking.service';

const statusValues = ['PENDING_PAYMENT', 'PENDING_CONFIRMATION', 'CONFIRMED', 'CHECKED_IN', 'IN_SERVICE', 'COMPLETED', 'CANCELLED', 'NO_SHOW', 'EXPIRED'] as const;
const meAppointmentQuery = paginationQuerySchema.extend({
  status: z.enum(statusValues).optional(),
  upcoming: z.enum(['true', 'false']).optional(),
});
const adminAppointmentQuery = paginationQuerySchema.extend({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  status: z.enum(statusValues).optional(),
  staffId: z.string().uuid().optional(),
});
const calendarQuery = z.object({
  from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  staffId: z.string().uuid().optional(),
});

@ApiTags('Booking')
@Controller('booking')
export class BookingController {
  constructor(private readonly booking: BookingService) {}

  @Public()
  @Throttle({ default: { limit: 180, ttl: 60_000 } })
  @Get('availability')
  availability(@Query(zodPipe(availabilityQuerySchema)) query: z.infer<typeof availabilityQuerySchema>) {
    return this.booking.availability({ serviceId: query.serviceId, date: query.date, staffId: query.staffId });
  }

  @OptionalAuth()
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  @Post('quote')
  quote(@Req() req: Request & { user?: AuthUser }, @Body(zodPipe(bookingQuoteSchema)) body: z.infer<typeof bookingQuoteSchema>) {
    return this.booking.quoteBooking(req.user ?? null, body);
  }

  @Roles('CUSTOMER')
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @Post('holds')
  createHold(@CurrentUser() user: AuthUser, @Body(zodPipe(holdCreateSchema)) body: z.infer<typeof holdCreateSchema>, @Req() req: Request) {
    return this.booking.createHold(user, body, requestMeta(req));
  }

  @Roles('CUSTOMER')
  @Get('holds/:id')
  getHold(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.booking.getHold(user, id);
  }

  @Roles('CUSTOMER')
  @Post('holds/:id/release')
  releaseHold(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.booking.releaseHold(user, id);
  }
}

@ApiTags('Appointments · Customer')
@ApiBearerAuth()
@Controller()
export class AppointmentsMeController {
  constructor(private readonly booking: BookingService) {}

  @Roles('CUSTOMER')
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @Post('appointments')
  create(@CurrentUser() user: AuthUser, @Body(zodPipe(appointmentCreateSchema)) body: z.infer<typeof appointmentCreateSchema>, @Req() req: Request) {
    return this.booking.createAppointment(user, body, requestMeta(req));
  }

  @Roles('CUSTOMER')
  @Get('me/appointments')
  list(@CurrentUser() user: AuthUser, @Query(zodPipe(meAppointmentQuery)) query: z.infer<typeof meAppointmentQuery>) {
    return this.booking.listMyAppointments(user, query);
  }

  @Roles('CUSTOMER')
  @Get('appointments/:id')
  get(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.booking.getAppointmentForActor(user, id);
  }

  @Roles('CUSTOMER')
  @Post('appointments/:id/reschedule')
  reschedule(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(zodPipe(rescheduleSchema)) body: z.infer<typeof rescheduleSchema>,
    @Req() req: Request,
  ) {
    return this.booking.reschedule(user, id, body, requestMeta(req));
  }

  @Roles('CUSTOMER')
  @Post('appointments/:id/cancel')
  cancel(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(zodPipe(cancelSchema)) body: z.infer<typeof cancelSchema>,
    @Req() req: Request,
  ) {
    return this.booking.cancel(user, id, body.reason, requestMeta(req));
  }
}

@ApiTags('Admin · Appointments')
@ApiBearerAuth()
@Controller('admin')
export class BookingAdminController {
  constructor(private readonly booking: BookingService) {}

  @Get('appointments')
  @RequirePermissions('appointments:read')
  list(@CurrentUser() user: AuthUser, @Query(zodPipe(adminAppointmentQuery)) query: z.infer<typeof adminAppointmentQuery>) {
    return this.booking.listAppointments(user, query);
  }

  @Get('calendar')
  @RequirePermissions('appointments:read')
  async calendar(@CurrentUser() user: AuthUser, @Query(zodPipe(calendarQuery)) query: z.infer<typeof calendarQuery>) {
    const result = await this.booking.listAppointments(user, { page: 1, limit: 100, from: query.from, to: query.to, staffId: query.staffId });
    return { items: result.items, from: query.from, to: query.to, total: result.total };
  }

  @Get('appointments/:id')
  @RequirePermissions('appointments:read')
  get(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.booking.getAppointmentForActor(user, id);
  }

  @Patch('appointments/:id/status')
  @RequirePermissions('appointments:write')
  advance(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(zodPipe(appointmentStatusSchema)) body: z.infer<typeof appointmentStatusSchema>,
    @Req() req: Request,
  ) {
    return this.booking.advanceStatus(user, id, body.status, body.note, requestMeta(req));
  }

  @Post('appointments/:id/cancel')
  @RequirePermissions('appointments:write')
  cancel(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(zodPipe(cancelSchema)) body: z.infer<typeof cancelSchema>,
    @Req() req: Request,
  ) {
    return this.booking.cancel(user, id, body.reason, requestMeta(req));
  }

  @Post('appointments/:id/reschedule')
  @RequirePermissions('appointments:write')
  reschedule(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(zodPipe(rescheduleSchema)) body: z.infer<typeof rescheduleSchema>,
    @Req() req: Request,
  ) {
    return this.booking.reschedule(user, id, body, requestMeta(req));
  }
}
