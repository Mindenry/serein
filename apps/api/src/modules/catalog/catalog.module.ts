import { Module } from '@nestjs/common';
import { CatalogAdminController } from './catalog.admin.controller';
import { CatalogAdminService } from './catalog.admin.service';
import { CatalogPublicController } from './catalog.public.controller';
import { CatalogPublicService } from './catalog.public.service';

@Module({
  controllers: [CatalogPublicController, CatalogAdminController],
  providers: [CatalogPublicService, CatalogAdminService],
  exports: [CatalogPublicService, CatalogAdminService],
})
export class CatalogModule {}
