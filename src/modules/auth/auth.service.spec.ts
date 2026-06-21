import { ConflictException } from '@nestjs/common';
import * as argon2 from 'argon2';

import { User } from '../../prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { EmailService } from '../notifications/email.service';
import { UsersService } from '../users/users.service';
import { AuthService } from './auth.service';
import { TokensService } from './tokens.service';

describe('AuthService.register', () => {
  let service: AuthService;
  let users: { findByEmail: jest.Mock; create: jest.Mock };
  let tokens: { issueTokenPair: jest.Mock };

  beforeEach(() => {
    users = {
      findByEmail: jest.fn(),
      create: jest.fn(),
    };
    tokens = {
      issueTokenPair: jest.fn().mockResolvedValue({
        accessToken: 'a',
        refreshToken: 'r',
        expiresIn: 900,
      }),
    };
    service = new AuthService(
      users as unknown as UsersService,
      tokens as unknown as TokensService,
      {} as unknown as PrismaService,
      {} as unknown as EmailService,
      {} as never,
    );
  });

  it('creates a base account with no business role and auto-logs in', async () => {
    users.findByEmail.mockResolvedValue(null);
    users.create.mockResolvedValue({
      id: 'u1',
      email: 'new@x.test',
      name: 'New',
      roles: [],
    } as unknown as User);

    const res = await service.register('new@x.test', 'Secret!2026', 'New');

    expect(users.create).toHaveBeenCalledWith({
      email: 'new@x.test',
      password: 'Secret!2026',
      name: 'New',
      roles: [],
    });
    expect(res.accessToken).toBe('a');
    expect(res.refreshToken).toBe('r');
    expect(res.user.roles).toEqual([]);
  });

  it('rejects a duplicate email with a 409 (log in instead)', async () => {
    users.findByEmail.mockResolvedValue({ id: 'u0' } as unknown as User);

    await expect(
      service.register('dup@x.test', 'Secret!2026', 'Dup'),
    ).rejects.toThrow(ConflictException);
    expect(users.create).not.toHaveBeenCalled();
  });
});

describe('UsersService.verifyPassword (nullable hash)', () => {
  const users = new UsersService({} as unknown as PrismaService);

  it('fails a user with no password set (not yet activated)', async () => {
    const user = { passwordHash: null } as unknown as User;
    expect(await users.verifyPassword(user, 'anything')).toBe(false);
  });

  it('verifies a real password against its hash', async () => {
    const hash = await argon2.hash('Secret!2026', { type: argon2.argon2id });
    const user = { passwordHash: hash } as unknown as User;
    expect(await users.verifyPassword(user, 'Secret!2026')).toBe(true);
    expect(await users.verifyPassword(user, 'wrong')).toBe(false);
  });
});
