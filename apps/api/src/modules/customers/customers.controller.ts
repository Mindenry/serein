import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Patch, Post, Query, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { z } from 'zod';
import {
  addressSchema,
  paginationQuerySchema,
  passwordChangeSchema,
  profileUpdateSchema,
} from '@serein/shared';
import { CurrentUser, RequirePermissions, Roles } from '../../common/decorators';
import { requestMeta } from '../../common/request';
import type { AuthUser } from '../../common/types';
import { zodPipe } from '../../common/zod.pipe';
import { CustomersService } from './customers.service';

const adminCustomerQuery = paginationQuerySchema.extend({
  status: z.enum(['active', 'inactive']).optional(),
});
const adminCustomerUpdate = z.object({
  fullName: z.string().trim().min(2).max(100).optional(),
  phone: z.string().trim().max(20).optional().or(z.literal('')),
  notes: z.string().trim().max(1000).optional().or(z.literal('')),
  marketingOptIn: z.boolean().optional(),
  isActive: z.boolean().optional(),
});

@ApiTags('Customer account')
@ApiBearerAuth()
@Roles('CUSTOMER')
@Controller('me')
export class CustomersMeController {
  constructor(private readonly customers: CustomersService) {}

  @Get('profile')
  getProfile(@CurrentUser() user: AuthUser) {
    return this.customers.getProfile(user);
  }

  @Patch('profile')
  updateProfile(@CurrentUser() user: AuthUser, @Body(zodPipe(profileUpdateSchema)) body: Record<string, any>, @Req() req: Request) {
    return this.customers.updateProfile(user, body, requestMeta(req));
  }

  @Post('password')
  changePassword(@CurrentUser() user: AuthUser, @Body(zodPipe(passwordChangeSchema)) body: z.infer<typeof passwordChangeSchema>, @Req() req: Request) {
    return this.customers.changePassword(user, body, requestMeta(req));
  }

  @Get('addresses')
  listAddresses(@CurrentUser() user: AuthUser) {
    return this.customers.listAddresses(user);
  }

  @Post('addresses')
  createAddress(@CurrentUser() user: AuthUser, @Body(zodPipe(addressSchema)) body: Record<string, any>, @Req() req: Request) {
    return this.customers.createAddress(user, body, requestMeta(req));
  }

  @Patch('addresses/:id')
  updateAddress(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(zodPipe(addressSchema.partial())) body: Record<string, any>,
    @Req() req: Request,
  ) {
    return this.customers.updateAddress(user, id, body, requestMeta(req));
  }

  @Delete('addresses/:id')
  deleteAddress(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Req() req: Request) {
    return this.customers.deleteAddress(user, id, requestMeta(req));
  }

  @Get('activity')
  activity(@CurrentUser() user: AuthUser) {
    return this.customers.activity(user);
  }
}

@ApiTags('Admin · Customers')
@ApiBearerAuth()
@Controller('admin/customers')
export class CustomersAdminController {
  constructor(private readonly customers: CustomersService) {}

  @Get()
  @RequirePermissions('customers:read')
  list(@CurrentUser() user: AuthUser, @Query(zodPipe(adminCustomerQuery)) query: z.infer<typeof adminCustomerQuery>) {
    return this.customers.listAdmin(user, query);
  }

  @Get(':id')
  @RequirePermissions('customers:read')
  get(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.customers.getAdminCustomer(user, id);
  }

  @Patch(':id')
  @RequirePermissions('customers:write')
  update(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(zodPipe(adminCustomerUpdate)) body: Record<string, any>,
    @Req() req: Request,
  ) {
    return this.customers.updateAdminCustomer(user, id, body, requestMeta(req));
  }
}
