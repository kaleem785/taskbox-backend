import { ConfigService } from '@nestjs/config';
import { Role } from '../../prisma/client';
import { EmailService } from '../notifications/email.service';
import { PartnerAuthService } from './partner-auth.service';

describe('PartnerAuthService', () => {
  let service: PartnerAuthService;
  let email: { send: jest.Mock };
  let tx: {
    user: { create: jest.Mock };
    passwordResetToken: { create: jest.Mock };
  };

  beforeEach(() => {
    email = { send: jest.fn().mockResolvedValue(undefined) };
    const config = {
      getOrThrow: jest.fn().mockReturnValue('7d'),
    } as unknown as ConfigService;
    tx = {
      user: {
        create: jest
          .fn()
          .mockResolvedValue({ id: 'u1', email: 'p@x.test', roles: [Role.PARTNER] }),
      },
      passwordResetToken: { create: jest.fn().mockResolvedValue({}) },
    };
    service = new PartnerAuthService(config, email as unknown as EmailService);
  });

  it('provisions a new partner User with roles [PARTNER] and no password', async () => {
    const user = await service.provisionNewPartnerUser(tx as never, {
      email: 'P@X.test',
      name: 'Ali',
    });

    const data = tx.user.create.mock.calls[0][0].data;
    expect(data.email).toBe('p@x.test'); // lowercased
    expect(data.name).toBe('Ali');
    expect(data.roles).toEqual([Role.PARTNER]);
    expect(data.passwordHash).toBeNull();
    expect(user.id).toBe('u1');
  });

  it('issues a 7-day activation token and returns a 6-digit OTP', async () => {
    const before = Date.now();
    const otp = await service.issueActivationTx(tx as never, 'u1');

    expect(otp).toMatch(/^\d{6}$/);
    const data = tx.passwordResetToken.create.mock.calls[0][0].data;
    expect(data.userId).toBe('u1');
    expect(typeof data.otpHash).toBe('string');
    expect(data.otpHash).not.toBe(otp); // hashed, not plaintext
    const sevenDays = 7 * 24 * 60 * 60 * 1000;
    const delta = data.expiresAt.getTime() - before;
    expect(delta).toBeGreaterThan(sevenDays - 5_000);
    expect(delta).toBeLessThan(sevenDays + 5_000);
  });

  it('sends exactly one welcome email containing the OTP', async () => {
    await service.sendWelcomeEmail('p@x.test', 'Ali', '123456');

    expect(email.send).toHaveBeenCalledTimes(1);
    const [to, subject, html] = email.send.mock.calls[0];
    expect(to).toBe('p@x.test');
    expect(subject).toMatch(/Welcome to TaskBox/i);
    expect(html).toContain('123456');
  });
});
