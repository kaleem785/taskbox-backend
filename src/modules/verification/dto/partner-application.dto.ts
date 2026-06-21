import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayUnique,
  IsArray,
  IsDateString,
  IsEnum,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Min,
} from 'class-validator';
import { ApplicantExperience, DocumentType } from '../../../prisma/client';

/**
 * Authenticated partner-application body. The applicant's `name`/`email` are
 * derived from the logged-in user (the single login identity), never the body,
 * so only the partner-specific fields are accepted here.
 */
export class ApplyPartnerDto {
  @ApiProperty({ example: '+923011112222' })
  @IsString()
  phone!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  cnic?: string;

  @ApiPropertyOptional({ example: '+923011112222' })
  @IsOptional()
  @IsString()
  whatsapp?: string;

  @ApiPropertyOptional({ enum: ['Male', 'Female'] })
  @IsOptional()
  @IsString()
  @IsIn(['Male', 'Female'])
  gender?: string;

  @ApiPropertyOptional({ description: 'Date of birth (ISO date)' })
  @IsOptional()
  @IsDateString()
  dob?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  cityId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  categoryId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  address?: string;

  @ApiPropertyOptional({ enum: ApplicantExperience })
  @IsOptional()
  @IsEnum(ApplicantExperience)
  experience?: ApplicantExperience;

  @ApiPropertyOptional({ type: [String], description: 'Desired area coverage' })
  @IsOptional()
  @IsArray()
  @ArrayUnique()
  @IsString({ each: true })
  areaIds?: string[];

  @ApiPropertyOptional({ type: [String], description: 'Desired zone coverage' })
  @IsOptional()
  @IsArray()
  @ArrayUnique()
  @IsString({ each: true })
  zoneIds?: string[];
}

/**
 * Request body for the public scoped presigned-upload route. The server derives
 * the storage `entityId` from the upload token's `applicantId` (never the
 * client) and maps `type` to the corresponding `verification.*` purpose — so a
 * token can only ever write to its own applicant's prefix.
 */
export class AppPresignedUploadDto {
  @ApiProperty({ enum: DocumentType })
  @IsEnum(DocumentType)
  type!: DocumentType;

  @ApiProperty({ example: 'image/jpeg' })
  @IsString()
  mimeType!: string;

  @ApiProperty({ description: 'File size in bytes' })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  size!: number;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsString()
  filename?: string;
}

export class AppUpdateDocumentDto {
  @ApiProperty({ description: 'Storage key returned after the R2 PUT' })
  @IsString()
  fileKey!: string;
}
