import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { DocumentType, Role } from '../../prisma/client';

import {
  AuthUser,
  CurrentUser,
} from '../../common/decorators/current-user.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import {
  AssignZonesDto,
  CreatePartnerDto,
  ToggleAvailabilityDto,
  UpdatePartnerDocumentDto,
  UpdatePartnerDto,
} from './dto/partner.dto';
import { PartnerQueryDto } from './dto/partner-query.dto';
import { PartnersService } from './partners.service';

@ApiBearerAuth()
@ApiTags('partners')
@Roles(Role.ADMIN)
@Controller('partners')
export class PartnersController {
  constructor(private readonly partners: PartnersService) {}

  @Get()
  list(@Query() q: PartnerQueryDto) {
    return this.partners.list({
      page: q.page,
      limit: q.limit,
      search: q.search,
      categoryId: q.categoryId,
      cityId: q.cityId,
      zoneId: q.zoneId,
      verified:
        q.verified === 'true' ? true : q.verified === 'false' ? false : undefined,
      availability:
        q.availability === 'true' ? true : q.availability === 'false' ? false : undefined,
    });
  }

  // ── Partner-app self routes (PARTNER role) ────────────────────────────────
  // Declared above `:id` so "me" is never parsed as a partner id.

  @Roles(Role.PARTNER)
  @Get('me')
  getMe(@CurrentUser() user: AuthUser) {
    return this.partners.getByUserId(user.id);
  }

  @Roles(Role.PARTNER)
  @Patch('me/availability')
  setMyAvailability(
    @CurrentUser() user: AuthUser,
    @Body() dto: ToggleAvailabilityDto,
  ) {
    return this.partners.setAvailabilityByUserId(user.id, dto.availability);
  }

  @Get(':id')
  get(@Param('id') id: string) {
    return this.partners.get(id);
  }

  @Post()
  create(@Body() dto: CreatePartnerDto) {
    return this.partners.create(dto);
  }

  @Patch(':id')
  update(@Param('id') id: string, @Body() dto: UpdatePartnerDto) {
    return this.partners.update(id, dto);
  }

  @Patch(':id/availability')
  setAvailability(@Param('id') id: string, @Body() dto: ToggleAvailabilityDto) {
    return this.partners.setAvailability(id, dto.availability);
  }

  @Patch(':id/zones')
  assignZones(@Param('id') id: string, @Body() dto: AssignZonesDto) {
    return this.partners.assignCoverage(id, dto.areaIds ?? [], dto.zoneIds);
  }

  @Patch(':id/documents/:type')
  updateDocument(
    @Param('id') id: string,
    @Param('type') type: DocumentType,
    @Body() dto: UpdatePartnerDocumentDto,
  ) {
    return this.partners.updateDocument(id, type, dto.fileKey);
  }
}
