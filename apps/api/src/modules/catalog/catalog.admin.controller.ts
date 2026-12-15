import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Patch, Post, Query, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import {
  categorySchema,
  paginationQuerySchema,
  productSchema,
  productUpdateSchema,
  serviceSchema,
  serviceUpdateSchema,
  variantSchema,
} from '@serein/shared';
import { CurrentUser, RequirePermissions } from '../../common/decorators';
import { requestMeta } from '../../common/request';
import type { AuthUser } from '../../common/types';
import { zodPipe } from '../../common/zod.pipe';
import { CatalogAdminService } from './catalog.admin.service';
import type { Request } from 'express';

const productAdminQuery = paginationQuerySchema.extend({
  categoryId: z.string().uuid().optional(),
  status: z.enum(['active', 'inactive']).optional(),
});
const serviceAdminQuery = z.object({
  search: z.string().trim().max(100).optional(),
  categoryId: z.string().uuid().optional(),
  status: z.enum(['active', 'inactive']).optional(),
});
const variantUpdateSchema = variantSchema.partial().omit({ stockQuantity: true });

@ApiTags('Admin · Catalog')
@ApiBearerAuth()
@Controller('admin')
export class CatalogAdminController {
  constructor(private readonly catalog: CatalogAdminService) {}

  // Product categories
  @Get('product-categories')
  @RequirePermissions('catalog:read')
  listProductCategories(@CurrentUser() user: AuthUser) {
    return this.catalog.listProductCategories(user);
  }

  @Post('product-categories')
  @RequirePermissions('catalog:write')
  createProductCategory(@CurrentUser() user: AuthUser, @Body(zodPipe(categorySchema)) body: Record<string, any>, @Req() req: Request) {
    return this.catalog.createProductCategory(user, body, requestMeta(req));
  }

  @Patch('product-categories/:id')
  @RequirePermissions('catalog:write')
  updateProductCategory(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body(zodPipe(categorySchema.partial())) body: Record<string, any>, @Req() req: Request) {
    return this.catalog.updateProductCategory(user, id, body, requestMeta(req));
  }

  @Delete('product-categories/:id')
  @RequirePermissions('catalog:write')
  deleteProductCategory(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Req() req: Request) {
    return this.catalog.deleteProductCategory(user, id, requestMeta(req));
  }

  // Products
  @Get('products')
  @RequirePermissions('catalog:read')
  listProducts(@CurrentUser() user: AuthUser, @Query(zodPipe(productAdminQuery)) query: z.infer<typeof productAdminQuery>) {
    return this.catalog.listProducts(user, query);
  }

  @Get('products/:id')
  @RequirePermissions('catalog:read')
  getProduct(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.catalog.getProduct(user, id);
  }

  @Post('products')
  @RequirePermissions('catalog:write')
  createProduct(@CurrentUser() user: AuthUser, @Body(zodPipe(productSchema)) body: Record<string, any>, @Req() req: Request) {
    return this.catalog.createProduct(user, body, requestMeta(req));
  }

  @Patch('products/:id')
  @RequirePermissions('catalog:write')
  updateProduct(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body(zodPipe(productUpdateSchema)) body: Record<string, any>, @Req() req: Request) {
    return this.catalog.updateProduct(user, id, body, requestMeta(req));
  }

  @Post('products/:id/variants')
  @RequirePermissions('catalog:write')
  createVariant(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body(zodPipe(variantSchema)) body: Record<string, any>, @Req() req: Request) {
    return this.catalog.createVariant(user, id, body, requestMeta(req));
  }

  @Patch('variants/:variantId')
  @RequirePermissions('catalog:write')
  updateVariant(@CurrentUser() user: AuthUser, @Param('variantId', ParseUUIDPipe) variantId: string, @Body(zodPipe(variantUpdateSchema)) body: Record<string, any>, @Req() req: Request) {
    return this.catalog.updateVariant(user, variantId, body, requestMeta(req));
  }

  // Service categories
  @Get('service-categories')
  @RequirePermissions('catalog:read')
  listServiceCategories(@CurrentUser() user: AuthUser) {
    return this.catalog.listServiceCategories(user);
  }

  @Post('service-categories')
  @RequirePermissions('catalog:write')
  createServiceCategory(@CurrentUser() user: AuthUser, @Body(zodPipe(categorySchema)) body: Record<string, any>, @Req() req: Request) {
    return this.catalog.createServiceCategory(user, body, requestMeta(req));
  }

  @Patch('service-categories/:id')
  @RequirePermissions('catalog:write')
  updateServiceCategory(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body(zodPipe(categorySchema.partial())) body: Record<string, any>, @Req() req: Request) {
    return this.catalog.updateServiceCategory(user, id, body, requestMeta(req));
  }

  @Delete('service-categories/:id')
  @RequirePermissions('catalog:write')
  deleteServiceCategory(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Req() req: Request) {
    return this.catalog.deleteServiceCategory(user, id, requestMeta(req));
  }

  // Services
  @Get('services')
  @RequirePermissions('catalog:read')
  listServices(@CurrentUser() user: AuthUser, @Query(zodPipe(serviceAdminQuery)) query: z.infer<typeof serviceAdminQuery>) {
    return this.catalog.listServices(user, query);
  }

  @Get('services/:id')
  @RequirePermissions('catalog:read')
  getService(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.catalog.getService(user, id);
  }

  @Post('services')
  @RequirePermissions('catalog:write')
  createService(@CurrentUser() user: AuthUser, @Body(zodPipe(serviceSchema)) body: Record<string, any>, @Req() req: Request) {
    return this.catalog.createService(user, body, requestMeta(req));
  }

  @Patch('services/:id')
  @RequirePermissions('catalog:write')
  updateService(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body(zodPipe(serviceUpdateSchema)) body: Record<string, any>, @Req() req: Request) {
    return this.catalog.updateService(user, id, body, requestMeta(req));
  }
}
