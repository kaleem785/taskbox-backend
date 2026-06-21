import { ExecutionContext, createParamDecorator } from '@nestjs/common';
import { Role } from '../../prisma/client';

export interface AuthUser {
  id: string;
  email: string;
  roles: Role[];
}

export const CurrentUser = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): AuthUser | undefined => {
    const request = ctx.switchToHttp().getRequest<{ user?: AuthUser }>();
    return request.user;
  },
);
