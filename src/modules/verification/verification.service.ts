import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import {
  ActivityEntityType,
  Applicant,
  ApplicantStatus,
  DocumentStatus,
  DocumentType,
  PartnerTier,
  Prisma,
  Role,
} from '../../prisma/client';

import { PrismaService } from '../../prisma/prisma.service';
import { PartnerAuthService } from '../auth/partner-auth.service';
import { ZonesService } from '../zones/zones.service';
import { canTransition } from './state-machine';
import type {
  ApproveApplicantDto,
  CreateApplicantDto,
  RejectApplicantDto,
  RequestChangesDto,
  UpdateApplicantDto,
  UpdateDocumentDto,
} from './dto/applicant.dto';
import type { ApplyPartnerDto } from './dto/partner-application.dto';

interface Actor {
  id?: string;
  name?: string;
}

export const VERIFICATION_EVENTS = {
  APPLICANT_CREATED: 'applicant.created',
  APPLICANT_UPDATED: 'applicant.updated',
  APPLICANT_APPROVED: 'applicant.approved',
  APPLICANT_REJECTED: 'applicant.rejected',
  APPLICANT_CHANGES_REQUESTED: 'applicant.changesRequested',
} as const;

@Injectable()
export class VerificationService {
  private readonly logger = new Logger(VerificationService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly events: EventEmitter2,
    private readonly zones: ZonesService,
    private readonly partnerAuth: PartnerAuthService,
  ) {}

  // ── Listing & detail ──────────────────────────────────────────────────────

  list(filter: { status?: ApplicantStatus; categoryId?: string; cityId?: string }) {
    const where: Prisma.ApplicantWhereInput = {
      ...(filter.status ? { status: filter.status } : {}),
      ...(filter.categoryId ? { categoryId: filter.categoryId } : {}),
      ...(filter.cityId ? { cityId: filter.cityId } : {}),
    };
    return this.prisma.applicant.findMany({
      where,
      orderBy: [{ status: 'asc' }, { createdAt: 'desc' }],
      include: {
        category: { select: { id: true, name: true } },
        city: { select: { id: true, name: true } },
        _count: { select: { documents: true } },
      },
    });
  }

  async get(id: string) {
    const applicant = await this.prisma.applicant.findUnique({
      where: { id },
      include: {
        category: { select: { id: true, name: true } },
        city: { select: { id: true, name: true } },
        documents: { orderBy: { type: 'asc' } },
        areas: { include: { area: { select: { id: true, name: true, cityId: true } } } },
        zones: { include: { zone: { select: { id: true, name: true, areaId: true } } } },
      },
    });
    if (!applicant) throw new NotFoundException('Applicant not found');
    const activityLog = await this.prisma.activityLog.findMany({
      where: { entityType: 'APPLICANT', entityId: id },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
    return { ...applicant, activityLog };
  }

  // ── Create & update ───────────────────────────────────────────────────────

  async create(
    input: CreateApplicantDto & { userId?: string },
    actor: Actor,
  ): Promise<Applicant> {
    const { areaIds, zoneIds, dob, ...rest } = input;
    await this.zones.assertValidCoverage(input.cityId, areaIds, zoneIds);
    const applicant = await this.prisma.$transaction(async (tx) => {
      const a = await tx.applicant.create({
        data: {
          ...rest,
          ...(dob ? { dob: new Date(dob) } : {}),
          areas: areaIds?.length
            ? { create: areaIds.map((areaId) => ({ areaId })) }
            : undefined,
          zones: zoneIds?.length
            ? { create: zoneIds.map((zoneId) => ({ zoneId })) }
            : undefined,
        },
      });
      // Seed one document row per type (all MISSING)
      await tx.applicantDocument.createMany({
        data: Object.values(DocumentType).map((type) => ({
          applicantId: a.id,
          type,
          status: DocumentStatus.MISSING,
        })),
      });
      await tx.activityLog.create({
        data: {
          entityType: ActivityEntityType.APPLICANT,
          entityId: a.id,
          event: 'application.created',
          detail: `Application opened for ${a.name}`,
          actorUserId: actor.id,
          actorName: actor.name,
          color: '#1E88E5',
        },
      });
      return a;
    });
    this.events.emit(VERIFICATION_EVENTS.APPLICANT_CREATED, { applicant });
    return applicant;
  }

  update(id: string, input: UpdateApplicantDto): Promise<Applicant> {
    return this.prisma.applicant.update({ where: { id }, data: input });
  }

  /**
   * Authenticated app submission. The applicant is tied to the logged-in user;
   * `name`/`email` come from that identity, not the body. Dedupes by `userId`:
   * one open (non-terminal) application per user — a second apply refreshes the
   * existing one instead of creating a duplicate.
   */
  async applyFromApp(userId: string, input: ApplyPartnerDto): Promise<Applicant> {
    const user = await this.prisma.user.findUniqueOrThrow({
      where: { id: userId },
      select: { id: true, name: true, email: true },
    });
    const existing = await this.prisma.applicant.findFirst({
      where: {
        userId: user.id,
        status: {
          notIn: [ApplicantStatus.APPROVED, ApplicantStatus.REJECTED],
        },
      },
      orderBy: { createdAt: 'desc' },
    });
    if (existing) {
      // Touch: writing a real field refreshes the @updatedAt timestamp.
      return this.prisma.applicant.update({
        where: { id: existing.id },
        data: { source: existing.source ?? 'App' },
      });
    }
    return this.create(
      {
        ...input,
        name: user.name,
        email: user.email ?? undefined,
        userId: user.id,
        source: 'App',
      },
      { name: user.name },
    );
  }

  /** The caller's most recent application + status (for the pre-approval app screen). */
  async getMyApplication(userId: string) {
    return this.prisma.applicant.findFirst({
      where: { userId },
      orderBy: { createdAt: 'desc' },
      include: {
        category: { select: { id: true, name: true } },
        city: { select: { id: true, name: true } },
        documents: { orderBy: { type: 'asc' } },
        areas: { include: { area: { select: { id: true, name: true } } } },
        zones: { include: { zone: { select: { id: true, name: true } } } },
      },
    });
  }

  // ── Documents ─────────────────────────────────────────────────────────────

  async updateDocument(
    applicantId: string,
    type: DocumentType,
    input: UpdateDocumentDto,
    actor: Actor,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const doc = await tx.applicantDocument.update({
        where: { applicantId_type: { applicantId, type } },
        data: {
          ...(input.fileKey ? { fileKey: input.fileKey, uploadedAt: new Date() } : {}),
          ...(input.status ? { status: input.status, reviewedAt: new Date() } : input.fileKey ? { status: DocumentStatus.UPLOADED } : {}),
          ...(input.feedback ? { feedback: input.feedback } : {}),
        },
      });
      // Promote to DOCS_REVIEW once anything is uploaded
      const applicant = await tx.applicant.findUnique({ where: { id: applicantId } });
      if (!applicant) throw new NotFoundException('Applicant not found');
      if (
        applicant.status === ApplicantStatus.PENDING &&
        input.fileKey
      ) {
        await tx.applicant.update({
          where: { id: applicantId },
          data: { status: ApplicantStatus.DOCS_REVIEW },
        });
      }
      await tx.activityLog.create({
        data: {
          entityType: ActivityEntityType.APPLICANT,
          entityId: applicantId,
          event: input.status === DocumentStatus.VALID
            ? 'document.approved'
            : input.status === DocumentStatus.NEEDS_FIX
            ? 'document.needsFix'
            : input.fileKey ? 'document.uploaded' : 'document.updated',
          detail: `${type}: ${input.status ?? (input.fileKey ? 'uploaded' : 'updated')}`,
          actorUserId: actor.id,
          actorName: actor.name,
          color: input.status === DocumentStatus.VALID ? '#00C853' : '#FFA726',
        },
      });
      this.events.emit(VERIFICATION_EVENTS.APPLICANT_UPDATED, { applicantId });
      return doc;
    });
  }

  // ── State transitions ─────────────────────────────────────────────────────

  async requestChanges(id: string, input: RequestChangesDto, actor: Actor) {
    await this.transition(id, ApplicantStatus.NEEDS_REVIEW, {
      event: 'application.changesRequested',
      detail: input.feedback,
      actor,
      color: '#FFA726',
      extra: { reviewCount: { increment: 1 } },
    });
    this.events.emit(VERIFICATION_EVENTS.APPLICANT_CHANGES_REQUESTED, {
      applicantId: id,
      feedback: input.feedback,
    });
    return this.get(id);
  }

  async approve(id: string, input: ApproveApplicantDto, actor: Actor) {
    const applicant = await this.prisma.applicant.findUnique({
      where: { id },
      include: { documents: true, areas: true, zones: true },
    });
    if (!applicant) throw new NotFoundException('Applicant not found');
    if (applicant.status !== ApplicantStatus.DOCS_REVIEW) {
      throw new BadRequestException(
        `Cannot approve from status ${applicant.status}`,
      );
    }

    // Coverage: admin override, else the applicant's submitted selection.
    const areaIds = input.areaIds ?? applicant.areas.map((a) => a.areaId);
    const zoneIds = input.zoneIds ?? applicant.zones.map((z) => z.zoneId);
    if (!zoneIds.length) {
      throw new BadRequestException(
        'At least one zone is required to approve a partner',
      );
    }
    await this.zones.assertValidCoverage(applicant.cityId, areaIds, zoneIds);

    // An accountless (admin-created) applicant needs an email to provision a login.
    if (!applicant.userId && !applicant.email) {
      throw new BadRequestException(
        'Applicant has no email — cannot provision a partner login',
      );
    }

    // Carry over documents (same opaque R2 keys) + derive profile photo.
    const docsWithFiles = applicant.documents.filter((d) => d.fileKey);
    const selfieKey = applicant.documents.find(
      (d) => d.type === DocumentType.SELFIE && d.fileKey,
    )?.fileKey;

    // Credential bootstrap depends on path. An applicant who applied from the
    // app already has a login (userId) — approval just links the Partner and
    // adds the PARTNER role (additive: a customer keeps CUSTOMER). An admin-
    // created applicant has no account — provision one + activation email.
    let partner;
    let welcome: { email: string; name: string; otp: string } | null = null;
    try {
      partner = await this.prisma.$transaction(async (tx) => {
        let userId: string;
        if (applicant.userId) {
          const u = await tx.user.findUniqueOrThrow({
            where: { id: applicant.userId },
            select: { roles: true },
          });
          const roles = Array.from(new Set([...u.roles, Role.PARTNER]));
          await tx.user.update({
            where: { id: applicant.userId },
            data: { roles: { set: roles } },
          });
          userId = applicant.userId;
        } else {
          const user = await this.partnerAuth.provisionNewPartnerUser(tx, {
            email: applicant.email!,
            name: applicant.name,
          });
          const otp = await this.partnerAuth.issueActivationTx(tx, user.id);
          welcome = { email: user.email, name: user.name, otp };
          userId = user.id;
        }

        const p = await tx.partner.create({
          data: {
            userId,
            name: applicant.name,
            phone: applicant.phone,
            email: applicant.email,
            cnic: applicant.cnic,
            whatsapp: applicant.whatsapp,
            gender: applicant.gender,
            dob: applicant.dob,
            address: applicant.address,
            experience: applicant.experience,
            categoryId: applicant.categoryId,
            cityId: applicant.cityId,
            applicantId: applicant.id,
            verified: true,
            availability: true,
            tier: input.tier,
            profilePhotoKey: selfieKey ?? undefined,
            areas: areaIds.length
              ? { create: areaIds.map((areaId) => ({ areaId })) }
              : undefined,
            zones: { create: zoneIds.map((zoneId) => ({ zoneId })) },
            documents: docsWithFiles.length
              ? {
                  create: docsWithFiles.map((d) => ({
                    type: d.type,
                    fileKey: d.fileKey,
                    uploadedAt: d.uploadedAt ?? new Date(),
                  })),
                }
              : undefined,
          },
        });
        await tx.applicant.update({
          where: { id },
          data: {
            status: ApplicantStatus.APPROVED,
            approvedAt: new Date(),
            profileCompletion: 100,
          },
        });
        await tx.activityLog.create({
          data: {
            entityType: ActivityEntityType.APPLICANT,
            entityId: id,
            event: 'application.approved',
            detail: `Approved · ${zoneIds.length} zones · tier ${input.tier ?? PartnerTier.Standard}`,
            actorUserId: actor.id,
            actorName: actor.name,
            color: '#00C853',
            meta: { areaIds, zoneIds, partnerId: p.id, tier: input.tier },
          },
        });
        return p;
      });
    } catch (err) {
      if (
        err instanceof Prisma.PrismaClientKnownRequestError &&
        err.code === 'P2002' &&
        (err.meta?.target as string[] | undefined)?.includes('phone')
      ) {
        throw new ConflictException(
          'A partner with this phone already exists',
        );
      }
      throw err;
    }

    // Activation email only for the accountless (provisioned) path. Authenticated
    // applicants already have a password and get no email. Sent post-commit so a
    // rolled-back approval never emails.
    if (welcome) {
      const w = welcome as { email: string; name: string; otp: string };
      await this.partnerAuth.sendWelcomeEmail(w.email, w.name, w.otp);
    }

    this.events.emit(VERIFICATION_EVENTS.APPLICANT_APPROVED, {
      applicantId: id,
      partnerId: partner.id,
    });
    return { applicant: await this.get(id), partner };
  }

  async reject(id: string, input: RejectApplicantDto, actor: Actor) {
    await this.transition(id, ApplicantStatus.REJECTED, {
      event: 'application.rejected',
      detail: input.reason,
      actor,
      color: '#E53935',
      extra: { rejectedAt: new Date(), rejectionReason: input.reason },
    });
    this.events.emit(VERIFICATION_EVENTS.APPLICANT_REJECTED, {
      applicantId: id,
      reason: input.reason,
    });
    return this.get(id);
  }

  // ── internals ────────────────────────────────────────────────────────────

  private async transition(
    id: string,
    to: ApplicantStatus,
    log: {
      event: string;
      detail: string;
      actor: Actor;
      color?: string;
      extra?: Prisma.ApplicantUpdateInput;
    },
  ): Promise<Applicant> {
    return this.prisma.$transaction(async (tx) => {
      const current = await tx.applicant.findUnique({ where: { id } });
      if (!current) throw new NotFoundException('Applicant not found');
      if (current.status !== to && !canTransition(current.status, to)) {
        throw new BadRequestException(
          `Invalid transition: ${current.status} → ${to}`,
        );
      }
      const updated = await tx.applicant.update({
        where: { id },
        data: { status: to, ...(log.extra ?? {}) },
      });
      await tx.activityLog.create({
        data: {
          entityType: ActivityEntityType.APPLICANT,
          entityId: id,
          event: log.event,
          detail: log.detail,
          actorUserId: log.actor.id,
          actorName: log.actor.name,
          color: log.color,
        },
      });
      return updated;
    });
  }
}
