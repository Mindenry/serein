import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Req,
  Res,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { Throttle } from '@nestjs/throttler';
import { ApiBearerAuth, ApiConsumes, ApiTags } from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { memoryStorage } from 'multer';
import { z } from 'zod';
import { paginationQuerySchema, paymentSubmitSchema, refundSchema, rejectSchema } from '@serein/shared';
import { CurrentUser, RequirePermissions, Roles } from '../../common/decorators';
import { requestMeta } from '../../common/request';
import type { AuthUser } from '../../common/types';
import { zodPipe } from '../../common/zod.pipe';
import { PaymentsService } from './payments.service';

const adminPaymentQuery = paginationQuerySchema.extend({
  status: z.enum(['PENDING', 'SUBMITTED', 'APPROVED', 'REJECTED', 'REFUNDED', 'PARTIALLY_REFUNDED']).optional(),
  method: z.enum(['PROMPTPAY_QR', 'BANK_TRANSFER', 'SANDBOX_CARD']).optional(),
  purpose: z.enum(['ORDER', 'DEPOSIT', 'BALANCE']).optional(),
});

@ApiTags('Payments · Customer')
@ApiBearerAuth()
@Controller('me/payments')
export class PaymentsMeController {
  constructor(private readonly payments: PaymentsService) {}

  @Roles('CUSTOMER')
  @Get()
  list(@CurrentUser() user: AuthUser) {
    return this.payments.listMine(user);
  }

  @Roles('CUSTOMER')
  @Get(':id')
  get(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.payments.getMine(user, id);
  }

  @Roles('CUSTOMER')
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @Post(':id/submit')
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(FileInterceptor('slip', { storage: memoryStorage(), limits: { fileSize: 5 * 1024 * 1024, files: 1 } }))
  submit(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(zodPipe(paymentSubmitSchema)) body: z.infer<typeof paymentSubmitSchema>,
    @UploadedFile() file: Express.Multer.File | undefined,
    @Req() req: Request,
  ) {
    return this.payments.submitSlip(user, id, body, file, requestMeta(req));
  }
}

@ApiTags('Payments · Files')
@ApiBearerAuth()
@Controller('payments')
export class PaymentsFileController {
  constructor(private readonly payments: PaymentsService) {}

  @Get(':id/slip')
  async slip(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Res() res: Response) {
    const file = await this.payments.getSlipFile(user, id);
    res.setHeader('Content-Type', file.mime);
    res.setHeader('Content-Disposition', `inline; filename*=UTF-8''${encodeURIComponent(file.filename)}`);
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.sendFile(file.path);
  }
}

@ApiTags('Admin · Payments')
@ApiBearerAuth()
@Controller('admin/payments')
export class PaymentsAdminController {
  constructor(private readonly payments: PaymentsService) {}

  @Get()
  @RequirePermissions('payments:read')
  list(@CurrentUser() user: AuthUser, @Query(zodPipe(adminPaymentQuery)) query: z.infer<typeof adminPaymentQuery>) {
    return this.payments.listAdmin(user, query);
  }

  @Get(':id')
  @RequirePermissions('payments:read')
  get(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.payments.getAdminDetail(user, id);
  }

  @Post(':id/approve')
  @RequirePermissions('payments:write')
  approve(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Req() req: Request) {
    return this.payments.approve(user, id, requestMeta(req));
  }

  @Post(':id/reject')
  @RequirePermissions('payments:write')
  reject(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(zodPipe(rejectSchema)) body: z.infer<typeof rejectSchema>,
    @Req() req: Request,
  ) {
    return this.payments.reject(user, id, body.reason, requestMeta(req));
  }

  @Post(':id/refund')
  @RequirePermissions('payments:write')
  refund(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(zodPipe(refundSchema)) body: z.infer<typeof refundSchema>,
    @Req() req: Request,
  ) {
    return this.payments.refund(user, id, body, requestMeta(req));
  }
}
