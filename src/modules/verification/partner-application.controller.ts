import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  UseGuards,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { JwtService, JwtSignOptions } from "@nestjs/jwt";
import { ApiBearerAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import { Throttle } from "@nestjs/throttler";

import {
  AuthUser,
  CurrentUser,
} from "../../common/decorators/current-user.decorator";
import { Public } from "../../common/decorators/public.decorator";
import { DocumentType } from "../../prisma/client";
import { StorageService, UploadPurpose } from "../storage/storage.service";
import {
  APPLICATION_UPLOAD_SCOPE,
  ApplicationUploadGuard,
} from "./application-upload.guard";
import {
  ApplyPartnerDto,
  AppPresignedUploadDto,
  AppUpdateDocumentDto,
} from "./dto/partner-application.dto";
import { VerificationService } from "./verification.service";

/** App-uploaded document type → storage purpose. Restricted to the
 *  `verification.*` set so a scoped token can only ever write applicant docs. */
const DOC_PURPOSE: Record<DocumentType, UploadPurpose> = {
  CNIC_FRONT: "verification.cnicFront",
  CNIC_BACK: "verification.cnicBack",
  SELFIE: "verification.selfie",
  CERTIFICATE: "verification.certificate",
  EXPERIENCE: "verification.experience",
};

/**
 * Authenticated, rate-limited partner-application surface for the mobile app.
 * Applying requires a logged-in user (any role) — a customer or fresh signup
 * applies to become a partner. The document routes stay `@Public()` but are
 * gated by the short-lived scoped upload token returned by `apply`.
 */
@ApiTags("partner-application")
@Controller("partners/apply")
export class PartnerApplicationController {
  constructor(
    private readonly verification: VerificationService,
    private readonly storage: StorageService,
    private readonly jwt: JwtService,
    private readonly config: ConfigService,
  ) {}

  @ApiBearerAuth()
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @Post()
  @ApiOperation({
    summary:
      "Apply to become a partner (authenticated; deduped per user). Returns a scoped upload token.",
  })
  async apply(@Body() dto: ApplyPartnerDto, @CurrentUser() user: AuthUser) {
    const applicant = await this.verification.applyFromApp(user.id, dto);
    const uploadToken = await this.jwt.signAsync(
      { applicantId: applicant.id, scope: APPLICATION_UPLOAD_SCOPE },
      {
        secret: this.config.get<string>("applicationUpload.secret"),
        expiresIn: this.config.get<string>("applicationUpload.ttl") ?? "30m",
      } as JwtSignOptions,
    );
    return { applicantId: applicant.id, uploadToken, status: applicant.status };
  }

  @ApiBearerAuth()
  @Get("me")
  @ApiOperation({
    summary:
      "The caller’s current partner application + status (null if none).",
  })
  myApplication(@CurrentUser() user: AuthUser) {
    return this.verification.getMyApplication(user.id);
  }

  @Public()
  @UseGuards(ApplicationUploadGuard)
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @Post(":id/documents/presigned-url")
  @ApiOperation({
    summary:
      "Request a presigned R2 upload URL for an applicant document (scoped token required)",
  })
  presignedUrl(@Param("id") id: string, @Body() dto: AppPresignedUploadDto) {
    // entityId is derived from the route param (already asserted to equal the
    // token's applicantId by the guard) — never from client-supplied data.
    return this.storage.getPresignedUploadUrl({
      purpose: DOC_PURPOSE[dto.type],
      entityId: id,
      mimeType: dto.mimeType,
      size: dto.size,
      filename: dto.filename,
    });
  }

  @Public()
  @UseGuards(ApplicationUploadGuard)
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @Patch(":id/documents/:type")
  @ApiOperation({
    summary:
      "Attach an uploaded document fileKey to the applicant (scoped token required)",
  })
  async updateDocument(
    @Param("id") id: string,
    @Param("type") type: DocumentType,
    @Body() dto: AppUpdateDocumentDto,
  ) {
    // The presigned PUT bypassed the API, so verify the object actually landed
    // in R2 (and belongs to this applicant's prefix) before persisting its key.
    await this.storage.assertUploadedObject({
      key: dto.fileKey,
      purpose: DOC_PURPOSE[type],
      entityId: id,
    });
    return this.verification.updateDocument(
      id,
      type,
      { fileKey: dto.fileKey },
      {
        name: "Partner App",
      },
    );
  }
}
