import { Controller, Get, Param, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { productQuerySchema, serviceQuerySchema, type ProductQuery, type ServiceQuery } from '@serein/shared';
import { Public } from '../../common/decorators';
import { zodPipe } from '../../common/zod.pipe';
import { CatalogPublicService } from './catalog.public.service';

@ApiTags('Public · Catalog')
@Controller('public')
export class CatalogPublicController {
  constructor(private readonly catalog: CatalogPublicService) {}

  @Public()
  @Get('product-categories')
  productCategories() {
    return this.catalog.listProductCategories();
  }

  @Public()
  @Get('products')
  products(@Query(zodPipe(productQuerySchema)) query: ProductQuery) {
    return this.catalog.listProducts(query);
  }

  @Public()
  @Get('products/:slug')
  product(@Param('slug') slug: string) {
    return this.catalog.getProductBySlug(slug);
  }

  @Public()
  @Get('service-categories')
  serviceCategories() {
    return this.catalog.listServiceCategories();
  }

  @Public()
  @Get('services')
  services(@Query(zodPipe(serviceQuerySchema)) query: ServiceQuery) {
    return this.catalog.listServices(query);
  }

  @Public()
  @Get('services/:slug')
  service(@Param('slug') slug: string) {
    return this.catalog.getServiceBySlug(slug);
  }

  @Public()
  @Get('promotions')
  promotions() {
    return this.catalog.listPublicPromotions();
  }
}
