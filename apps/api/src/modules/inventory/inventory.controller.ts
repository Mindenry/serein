import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { inventoryAdjustSchema, paginationQuerySchema, supplierSchema, type InventoryAdjustInput } from './inventory.schemas';
import { CurrentUser, RequirePermissions } from '../../common/decorators';
import { requestMeta } from '../../common/request';
import type { AuthUser } from '../../common/types';
import { zodPipe } from '../../common/zod.pipe';
import { InventoryService } from './inventory.service';
import type { Request } from 'express';

const inventoryQuery = paginationQuerySchema.extend({
  lowStock: z.enum(['true', 'false']).optional(),
  categoryId: z.string().uuid().optional(),
});
const movementQuery = paginationQuerySchema.extend({
  variantId: z.string().uuid().optional(),
  type: z.enum(['PURCHASE_IN', 'SALE_OUT', 'RETURN_IN', 'ADJUSTMENT', 'RESERVED', 'RELEASED']).optional(),
});

@ApiTags('Admin · Inventory')
@ApiBearerAuth()
@Controller('admin')
export class InventoryController {
  constructor(private readonly inventory: InventoryService) {}

  @Get('inventory')
  @RequirePermissions('inventory:read')
  listInventory(@CurrentUser() user: AuthUser, @Query(zodPipe(inventoryQuery)) query: z.infer<typeof inventoryQuery>) {
    return this.inventory.listInventory(user, query);
  }

  @Get('inventory/movements')
  @RequirePermissions('inventory:read')
  listMovements(@CurrentUser() user: AuthUser, @Query(zodPipe(movementQuery)) query: z.infer<typeof movementQuery>) {
    return this.inventory.listMovements(user, query);
  }

  @Post('inventory/:variantId/adjust')
  @RequirePermissions('inventory:write')
  adjust(
    @CurrentUser() user: AuthUser,
    @Param('variantId', ParseUUIDPipe) variantId: string,
    @Body(zodPipe(inventoryAdjustSchema)) body: InventoryAdjustInput,
    @Req() req: Request,
  ) {
    return this.inventory.adjust(user, variantId, body, requestMeta(req));
  }

  @Get('suppliers')
  @RequirePermissions('inventory:read')
  listSuppliers(@CurrentUser() user: AuthUser) {
    return this.inventory.listSuppliers(user);
  }

  @Post('suppliers')
  @RequirePermissions('inventory:write')
  createSupplier(@CurrentUser() user: AuthUser, @Body(zodPipe(supplierSchema)) body: Record<string, any>, @Req() req: Request) {
    return this.inventory.createSupplier(user, body, requestMeta(req));
  }

  @Patch('suppliers/:id')
  @RequirePermissions('inventory:write')
  updateSupplier(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body(zodPipe(supplierSchema.partial())) body: Record<string, any>, @Req() req: Request) {
    return this.inventory.updateSupplier(user, id, body, requestMeta(req));
  }
}
