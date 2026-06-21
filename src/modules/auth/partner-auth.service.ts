import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Prisma, Role, User } from '../../prisma/client';
import * as argon2 from 'argon2';

import { EmailService } from '../notifications/email.service';
import {
  escapeHtml,
  generateNumericOtp,
  parseDurationToMs,
} from './otp.util';

/**
 * Credential bootstrap for partners that have no prior login account: the
 * admin-add path (`POST /partners`) and approval of an admin-created applicant.
 * An authenticated applicant who applies from the app already has a password —
 * approval just links the Partner and never goes through here.
 */
@Injectable()
export class PartnerAuthService {
  constructor(
    private readonly config: ConfigService,
    private readonly email: EmailService,
  ) {}

  /**
   * Create the login identity for a partner who is being onboarded without a
   * prior account. The user has no password — they set one via the activation
   * (password-reset) email — and carries the PARTNER role from the start.
   */
  provisionNewPartnerUser(
    tx: Prisma.TransactionClient,
    input: { email: string; name: string },
  ): Promise<User> {
    return tx.user.create({
      data: {
        email: input.email.toLowerCase(),
        name: input.name,
        roles: [Role.PARTNER],
        passwordHash: null,
      },
    });
  }

  /**
   * Issue a long-lived activation token (a PasswordResetToken) so the new
   * partner can set their first password. Returns the plaintext OTP to email.
   */
  async issueActivationTx(
    tx: Prisma.TransactionClient,
    userId: string,
  ): Promise<string> {
    const otp = generateNumericOtp();
    const otpHash = await argon2.hash(otp, { type: argon2.argon2id });
    const ttlMs = parseDurationToMs(
      this.config.getOrThrow<string>('partner.activationTtl'),
    );
    const expiresAt = new Date(Date.now() + ttlMs);
    await tx.passwordResetToken.create({
      data: { userId, otpHash, expiresAt },
    });
    return otp;
  }

  /** Welcome + set-password email sent after a new partner account is provisioned. */
  async sendWelcomeEmail(email: string, name: string, otp: string): Promise<void> {
    await this.email.send(
      email,
      'Welcome to TaskBox — set your password',
      `<p>Hello ${escapeHtml(name)},</p>
       <p>An account has been created for you on the TaskBox partner app. Use this
       activation code to set your password:</p>
       <p style="font-size:24px;letter-spacing:4px"><b>${otp}</b></p>
       <p>Open the app, choose “Set password”, and enter the code along with your
       new password. If you weren't expecting this, you can ignore this email.</p>`,
    );
  }
}
