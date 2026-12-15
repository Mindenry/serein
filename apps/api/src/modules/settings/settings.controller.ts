import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Patch, Post, Query, Req } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import {
  contactMessageSchema,
  paginationQuerySchema,
  settingsPatchSchema,
  testimonialSchema,
  type ContactMessageInput,
  type SettingsPatchInput,
  type TestimonialInput,
} from './settings.schemas';
import { CurrentUser, Public, RequirePermissions } from '../../common/decorators';
import { requestMeta } from '../../common/request';
import type { AuthUser } from '../../common/types';
import { zodPipe } from '../../common/zod.pipe';
import { SettingsService } from './settings.service';
import type { Request } from 'express';

const messageQuerySchema = paginationQuerySchema.extend({
  status: z.enum(['NEW', 'READ', 'ARCHIVED']).optional(),
});
const messageStatusSchema = z.object({ status: z.enum(['NEW', 'READ', 'ARCHIVED']) });

@ApiTags('Public · Business')
@Controller('public')
export class PublicSettingsController {
  constructor(private readonly settings: SettingsService) {}

  @Public()
  @Get('business')
  business() {
    return this.settings.publicBusinessInfo();
  }

  @Public()
  @Get('testimonials')
  async testimonials() {
    const rows = await this.settings.listTestimonials(true);
    return rows.map((row) => ({
      id: row.id,
      customerName: row.customerName,
      caption: row.caption,
      quote: row.quote,
      rating: row.rating,
    }));
  }

  @Public()
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @Post('contact')
  contact(@Body(zodPipe(contactMessageSchema)) body: ContactMessageInput) {
    return this.settings.createContactMessage(body);
  }
}

@ApiTags('Admin · Settings')
@ApiBearerAuth()
@Controller('admin')
export class AdminSettingsController {
  constructor(private readonly settings: SettingsService) {}

  @Get('settings')
  @RequirePermissions('settings:read')
  getSettings(@CurrentUser() user: AuthUser) {
    return this.settings.getAll(user.businessId);
  }

  @Patch('settings')
  @RequirePermissions('settings:write')
  updateSettings(
    @CurrentUser() user: AuthUser,
    @Body(zodPipe(settingsPatchSchema)) body: SettingsPatchInput,
    @Req() req: Request,
  ) {
    return this.settings.update(user, body.settings, requestMeta(req));
  }

  @Get('testimonials')
  @RequirePermissions('settings:read')
  listTestimonials() {
    return this.settings.listTestimonials(false);
  }

  @Post('testimonials')
  @RequirePermissions('content:write')
  createTestimonial(
    @CurrentUser() user: AuthUser,
    @Body(zodPipe(testimonialSchema)) body: TestimonialInput,
    @Req() req: Request,
  ) {
    return this.settings.createTestimonial(user, body, requestMeta(req));
  }

  @Patch('testimonials/:id')
  @RequirePermissions('content:write')
  updateTestimonial(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(zodPipe(testimonialSchema.partial())) body: Partial<TestimonialInput>,
    @Req() req: Request,
  ) {
    return this.settings.updateTestimonial(user, id, body, requestMeta(req));
  }

  @Delete('testimonials/:id')
  @RequirePermissions('content:write')
  deleteTestimonial(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Req() req: Request) {
    return this.settings.deleteTestimonial(user, id, requestMeta(req));
  }

  @Get('contact-messages')
  @RequirePermissions('messages:read')
  listMessages(@Query(zodPipe(messageQuerySchema)) query: z.infer<typeof messageQuerySchema>) {
    return this.settings.listContactMessages(query);
  }

  @Patch('contact-messages/:id')
  @RequirePermissions('messages:write')
  updateMessage(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(zodPipe(messageStatusSchema)) body: z.infer<typeof messageStatusSchema>,
    @Req() req: Request,
  ) {
    return this.settings.updateContactMessageStatus(user, id, body.status, requestMeta(req));
  }
}
