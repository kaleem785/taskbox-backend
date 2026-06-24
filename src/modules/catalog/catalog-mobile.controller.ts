import { Controller, Get, Param, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';

import { Public } from '../../common/decorators/public.decorator';
import { CatalogService } from './catalog.service';

/**
 * Aggregated, public read endpoints for the customer/mobile app. Each route
 * resolves a whole screen in one round-trip by composing the existing catalog
 * service methods.
 */
@ApiTags('catalog')
@Controller('catalog/mobile')
export class CatalogMobileController {
  constructor(private readonly catalog: CatalogService) {}

  @Public()
  @Get('home')
  @ApiOperation({
    summary: 'Home screen: categories grid + admin-curated home sections',
  })
  getHome() {
    return this.catalog.getMobileHome();
  }

  @Public()
  @Get('category/:id')
  @ApiOperation({
    summary: 'Category detail: category, Top Services (isPopular) + all services',
  })
  getCategory(@Param('id') id: string, @Query('cityId') cityId?: string) {
    return this.catalog.getMobileCategory(id, { cityId });
  }

  @Public()
  @Get('service/:id')
  @ApiOperation({
    summary: 'Service detail: service, variant tabs, variants + packages',
  })
  getService(@Param('id') id: string, @Query('tabSlug') tabSlug?: string) {
    return this.catalog.getMobileService(id, { tabSlug });
  }
}
