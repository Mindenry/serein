import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Put, Query, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { DateTime } from 'luxon';
import { z } from 'zod';
import {
  appointmentStatusSchema,
  scheduleBulkSchema,
  staffCreateSchema,
  staffUpdateSchema,
  timeOffCreateSchema,
  timeOffDecisionSchema,
} from '@serein/shared';
import { CurrentUser, RequirePermissions, Roles } from '../../common/decorators';
import { requestMeta } from '../../common/request';
import type { AuthUser } from '../../common/types';
import { zodPipe } from '../../common/zod.pipe';
import { StaffService } from './staff.service';

const dateOnly = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const timeOffQuery = z.object({
  status: z.enum(['PENDING', 'APPROVED', 'REJECTED']).optional(),
  staffId: z.string().uuid().optional(),
});
const calendarQuery = z.object({
  from: dateOnly.optional(),
  to: dateOnly.optional(),
  date: dateOnly.optional(),
});
const emptyToUndefined = (value: unknown) => (value === '' || value === null ? undefined : value);

@ApiTags('Admin · Staff')
@ApiBearerAuth()
@Controller('admin/staff')
export class StaffAdminController {
  constructor(private readonly staff: StaffService) {}

  @Get()
  @RequirePermissions('staff:read')
  list(@CurrentUser() user: AuthUser) {
    return this.staff.list(user);
  }

  @Post()
  @RequirePermissions('staff:write')
  create(@CurrentUser() user: AuthUser, @Body(zodPipe(staffCreateSchema)) body: Record<string, any>, @Req() req: Request) {
    return this.staff.create(user, body, requestMeta(req));
  }

  @Get(':id')
  @RequirePermissions('staff:read')
  get(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.staff.get(user, id);
  }

  @Patch(':id')
  @RequirePermissions('staff:write')
  update(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body(zodPipe(staffUpdateSchema)) body: Record<string, any>, @Req() req: Request) {
    return this.staff.update(user, id, body, requestMeta(req));
  }
}

@ApiTags('Admin · Schedules')
@ApiBearerAuth()
@Controller('admin')
export class SchedulesAdminController {
  constructor(private readonly staff: StaffService) {}

  @Put('staff/:staffId/schedule')
  @RequirePermissions('schedules:write')
  setSchedule(
    @CurrentUser() user: AuthUser,
    @Param('staffId', ParseUUIDPipe) staffId: string,
    @Body(zodPipe(scheduleBulkSchema)) body: z.infer<typeof scheduleBulkSchema>,
    @Req() req: Request,
  ) {
    return this.staff.setSchedule(user, staffId, body, requestMeta(req));
  }

  @Get('time-off')
  @RequirePermissions('schedules:read')
  listTimeOff(@CurrentUser() user: AuthUser, @Query(zodPipe(timeOffQuery)) query: z.infer<typeof timeOffQuery>) {
    return this.staff.listTimeOff(user, query);
  }

  @Post('staff/:staffId/time-off')
  @RequirePermissions('schedules:write')
  createTimeOff(
    @CurrentUser() user: AuthUser,
    @Param('staffId', ParseUUIDPipe) staffId: string,
    @Body(zodPipe(timeOffCreateSchema)) body: z.infer<typeof timeOffCreateSchema>,
    @Req() req: Request,
  ) {
    return this.staff.createTimeOff(user, staffId, body, requestMeta(req));
  }

  @Patch('time-off/:id')
  @RequirePermissions('schedules:write')
  decideTimeOff(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(zodPipe(timeOffDecisionSchema)) body: z.infer<typeof timeOffDecisionSchema>,
    @Req() req: Request,
  ) {
    return this.staff.decideTimeOff(user, id, body, requestMeta(req));
  }
}

@ApiTags('Staff portal')
@ApiBearerAuth()
@Roles('STAFF')
@Controller('staff')
export class StaffPortalController {
  constructor(private readonly staff: StaffService) {}

  @Get('me')
  me(@CurrentUser() user: AuthUser) {
    return this.staff.myProfile(user);
  }

  @Get('overview')
  overview(@CurrentUser() user: AuthUser, @Query('date') date?: string) {
    return this.staff.myOverview(user, date);
  }

  @Get('calendar')
  async calendar(@CurrentUser() user: AuthUser, @Query(zodPipe(calendarQuery)) query: z.infer<typeof calendarQuery>) {
    const from = query.from ?? query.date ?? DateTime.now().setZone('Asia/Bangkok').toISODate()!;
    const to = query.to ?? query.date ?? DateTime.fromISO(from).plus({ days: 7 }).toISODate()!;
    const items = await this.staff.myCalendar(user, from, to);
    return { items, from, to };
  }

  @Get('time-off')
  async timeOff(@CurrentUser() user: AuthUser) {
    const profile = await this.staff.myProfile(user);
    return profile.timeOff;
  }

  @Post('time-off')
  requestTimeOff(
    @CurrentUser() user: AuthUser,
    @Body(zodPipe(timeOffCreateSchema)) body: z.infer<typeof timeOffCreateSchema>,
    @Req() req: Request,
  ) {
    return this.staff.requestTimeOff(user, body, requestMeta(req));
  }

  @Get('appointments/:id')
  getAppointment(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.staff.myAppointment(user, id);
  }

  @Patch('appointments/:id/status')
  updateStatus(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(zodPipe(appointmentStatusSchema)) body: z.infer<typeof appointmentStatusSchema>,
    @Req() req: Request,
  ) {
    return this.staff.updateAppointmentStatus(user, id, body.status, body.note, requestMeta(req));
  }
}

export { emptyToUndefined };
