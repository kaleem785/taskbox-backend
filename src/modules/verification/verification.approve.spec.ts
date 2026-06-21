import { EventEmitter2 } from '@nestjs/event-emitter';

import { ApplicantStatus, DocumentType, Role } from '../../prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { PartnerAuthService } from '../auth/partner-auth.service';
import { ZonesService } from '../zones/zones.service';
import { VerificationService } from './verification.service';

/**
 * approve() carries the applicant's coverage + documents into the Partner, and
 * its credential bootstrap depends on the path:
 *  - applicant WITH userId (applied from the app) → link Partner, add PARTNER
 *    role additively, NO activation email.
 *  - applicant WITHOUT userId (admin-created) → provision a User + activation
 *    email. Prisma + PartnerAuthService are fully mocked — pure logic, no DB.
 */
describe('VerificationService.approve', () => {
  let service: VerificationService;
  let tx: {
    partner: { create: jest.Mock };
    applicant: { update: jest.Mock };
    activityLog: { create: jest.Mock };
    user: { findUniqueOrThrow: jest.Mock; update: jest.Mock };
  };
  let prisma: {
    applicant: { findUnique: jest.Mock };
    activityLog: { findMany: jest.Mock };
    $transaction: jest.Mock;
  };
  let zones: { assertValidCoverage: jest.Mock };
  let partnerAuth: {
    provisionNewPartnerUser: jest.Mock;
    issueActivationTx: jest.Mock;
    sendWelcomeEmail: jest.Mock;
  };

  const baseApplicant = {
    id: 'app1',
    userId: null as string | null,
    name: 'Ali',
    phone: '+923001112222',
    email: 'ali@x.test',
    cnic: '35202-1',
    whatsapp: '+923001112222',
    gender: 'Male',
    dob: new Date('1995-01-01'),
    address: 'Street 1',
    experience: 'Y1_3',
    categoryId: 'cat1',
    cityId: 'c1',
    status: ApplicantStatus.DOCS_REVIEW as ApplicantStatus,
    areas: [{ applicantId: 'app1', areaId: 'a1' }],
    zones: [{ applicantId: 'app1', zoneId: 'z1' }],
    documents: [
      { type: DocumentType.CNIC_FRONT, fileKey: 'k-cnic', uploadedAt: new Date() },
      { type: DocumentType.SELFIE, fileKey: 'k-selfie', uploadedAt: new Date() },
      { type: DocumentType.CERTIFICATE, fileKey: null, uploadedAt: null },
    ],
  };

  function setup(applicant: typeof baseApplicant) {
    tx = {
      partner: { create: jest.fn().mockResolvedValue({ id: 'p1' }) },
      applicant: { update: jest.fn().mockResolvedValue({}) },
      activityLog: { create: jest.fn().mockResolvedValue({}) },
      user: {
        findUniqueOrThrow: jest.fn().mockResolvedValue({ roles: [Role.CUSTOMER] }),
        update: jest.fn().mockResolvedValue({}),
      },
    };
    prisma = {
      applicant: { findUnique: jest.fn() },
      activityLog: { findMany: jest.fn().mockResolvedValue([]) },
      $transaction: jest.fn((cb: (t: typeof tx) => unknown) => cb(tx)),
    };
    zones = { assertValidCoverage: jest.fn().mockResolvedValue(undefined) };
    partnerAuth = {
      provisionNewPartnerUser: jest
        .fn()
        .mockResolvedValue({ id: 'u-new', email: 'ali@x.test', name: 'Ali' }),
      issueActivationTx: jest.fn().mockResolvedValue('654321'),
      sendWelcomeEmail: jest.fn().mockResolvedValue(undefined),
    };

    // First call: approve()'s load. Subsequent: get() detail.
    prisma.applicant.findUnique
      .mockResolvedValueOnce(applicant)
      .mockResolvedValue({ ...applicant, activityLog: [] });

    service = new VerificationService(
      prisma as unknown as PrismaService,
      new EventEmitter2() as unknown as EventEmitter2,
      zones as unknown as ZonesService,
      partnerAuth as unknown as PartnerAuthService,
    );
  }

  // ── admin-created applicant (no account) ──────────────────────────────────

  describe('without userId (admin-created)', () => {
    beforeEach(() => setup({ ...baseApplicant, userId: null }));

    it('defaults coverage to the applicant selection and creates Partner join rows', async () => {
      await service.approve('app1', {}, { id: 'admin', name: 'admin@x' });

      expect(zones.assertValidCoverage).toHaveBeenCalledWith('c1', ['a1'], ['z1']);
      const data = tx.partner.create.mock.calls[0][0].data;
      expect(data.areas).toEqual({ create: [{ areaId: 'a1' }] });
      expect(data.zones).toEqual({ create: [{ zoneId: 'z1' }] });
      expect(data.applicantId).toBe('app1');
    });

    it('provisions a new User, links it, and emails the activation code', async () => {
      await service.approve('app1', {}, { id: 'admin', name: 'admin@x' });

      expect(partnerAuth.provisionNewPartnerUser).toHaveBeenCalledTimes(1);
      expect(partnerAuth.issueActivationTx).toHaveBeenCalledWith(tx, 'u-new');
      expect(tx.partner.create.mock.calls[0][0].data.userId).toBe('u-new');
      expect(partnerAuth.sendWelcomeEmail).toHaveBeenCalledTimes(1);
      expect(partnerAuth.sendWelcomeEmail).toHaveBeenCalledWith(
        'ali@x.test',
        'Ali',
        '654321',
      );
      // No existing account to mutate roles on.
      expect(tx.user.update).not.toHaveBeenCalled();
    });

    it('copies whatsapp/gender/dob and sets profilePhotoKey from the selfie', async () => {
      await service.approve('app1', {}, { id: 'admin', name: 'admin@x' });

      const data = tx.partner.create.mock.calls[0][0].data;
      expect(data.whatsapp).toBe('+923001112222');
      expect(data.gender).toBe('Male');
      expect(data.dob).toEqual(new Date('1995-01-01'));
      expect(data.profilePhotoKey).toBe('k-selfie');
      expect(data.documents.create).toHaveLength(2);
    });

    it('rejects approval when there is no email to provision a login', async () => {
      setup({ ...baseApplicant, userId: null, email: null as unknown as string });
      await expect(
        service.approve('app1', {}, { id: 'admin', name: 'admin@x' }),
      ).rejects.toThrow(/email/i);
    });
  });

  // ── app applicant (existing account) ──────────────────────────────────────

  describe('with userId (applied from the app)', () => {
    beforeEach(() => setup({ ...baseApplicant, userId: 'u-existing' }));

    it('links the existing user and adds PARTNER additively (keeps CUSTOMER), no email', async () => {
      await service.approve('app1', {}, { id: 'admin', name: 'admin@x' });

      expect(tx.partner.create.mock.calls[0][0].data.userId).toBe('u-existing');
      expect(tx.user.update).toHaveBeenCalledTimes(1);
      const roles = tx.user.update.mock.calls[0][0].data.roles.set;
      expect(roles).toEqual(expect.arrayContaining([Role.CUSTOMER, Role.PARTNER]));
      expect(roles).toHaveLength(2);
      expect(partnerAuth.provisionNewPartnerUser).not.toHaveBeenCalled();
      expect(partnerAuth.sendWelcomeEmail).not.toHaveBeenCalled();
    });

    it('does not duplicate PARTNER if the user already has it', async () => {
      setup({ ...baseApplicant, userId: 'u-existing' });
      tx.user.findUniqueOrThrow.mockResolvedValue({
        roles: [Role.CUSTOMER, Role.PARTNER],
      });

      await service.approve('app1', {}, { id: 'admin', name: 'admin@x' });

      const roles = tx.user.update.mock.calls[0][0].data.roles.set;
      expect(roles).toHaveLength(2);
    });
  });

  // ── guards ────────────────────────────────────────────────────────────────

  it('rejects approval from a non-DOCS_REVIEW status', async () => {
    setup({ ...baseApplicant, status: ApplicantStatus.PENDING });
    await expect(
      service.approve('app1', {}, { id: 'admin', name: 'admin@x' }),
    ).rejects.toThrow(/Cannot approve/);
  });
});
