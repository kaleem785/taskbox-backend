import { ExecutionContext, ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Role } from '../../prisma/client';

import { RolesGuard } from './roles.guard';
import type { AuthUser } from '../decorators/current-user.decorator';

function contextWith(user: AuthUser | undefined): ExecutionContext {
  return {
    switchToHttp: () => ({ getRequest: () => ({ user }) }),
    getHandler: () => undefined,
    getClass: () => undefined,
  } as unknown as ExecutionContext;
}

function guardRequiring(required: Role[] | undefined): RolesGuard {
  const reflector = {
    getAllAndOverride: jest.fn().mockReturnValue(required),
  } as unknown as Reflector;
  return new RolesGuard(reflector);
}

const userWith = (...roles: Role[]): AuthUser => ({
  id: 'u1',
  email: 'u@x.test',
  roles,
});

describe('RolesGuard (multi-role intersection)', () => {
  it('allows when no roles are required', () => {
    const guard = guardRequiring(undefined);
    expect(guard.canActivate(contextWith(userWith()))).toBe(true);
  });

  it('allows a [CUSTOMER, PARTNER] token on a PARTNER-only route', () => {
    const guard = guardRequiring([Role.PARTNER]);
    expect(
      guard.canActivate(contextWith(userWith(Role.CUSTOMER, Role.PARTNER))),
    ).toBe(true);
  });

  it('rejects a [CUSTOMER] token on an ADMIN-only route', () => {
    const guard = guardRequiring([Role.ADMIN]);
    expect(() => guard.canActivate(contextWith(userWith(Role.CUSTOMER)))).toThrow(
      ForbiddenException,
    );
  });

  it('passes a [CUSTOMER, PARTNER] token on both CUSTOMER and PARTNER routes', () => {
    expect(
      guardRequiring([Role.CUSTOMER]).canActivate(
        contextWith(userWith(Role.CUSTOMER, Role.PARTNER)),
      ),
    ).toBe(true);
    expect(
      guardRequiring([Role.PARTNER]).canActivate(
        contextWith(userWith(Role.CUSTOMER, Role.PARTNER)),
      ),
    ).toBe(true);
  });

  it('allows when the user has any one of several required roles', () => {
    const guard = guardRequiring([Role.ADMIN, Role.EXAMINER]);
    expect(guard.canActivate(contextWith(userWith(Role.EXAMINER)))).toBe(true);
  });

  it('rejects when the user is not authenticated', () => {
    const guard = guardRequiring([Role.ADMIN]);
    expect(() => guard.canActivate(contextWith(undefined))).toThrow(
      ForbiddenException,
    );
  });
});
