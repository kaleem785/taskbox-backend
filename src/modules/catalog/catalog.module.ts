import { Module } from '@nestjs/common';
import { CatalogController } from './catalog.controller';
import { CatalogMobileController } from './catalog-mobile.controller';
import { CatalogService } from './catalog.service';

@Module({
  controllers: [CatalogController, CatalogMobileController],
  providers: [CatalogService],
  exports: [CatalogService],
})
export class CatalogModule {}
