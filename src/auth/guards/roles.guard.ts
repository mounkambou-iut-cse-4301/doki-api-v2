// src/auth/guards/roles.guard.ts
import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { UserType } from 'generated/prisma';
import { FORBIDDEN_ROLE_RESPONSE, ROLES_KEY } from '../roles.constants';

/** À placer après JwtAuthGuard : compare le userType signé dans le JWT. */
@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(ctx: ExecutionContext): boolean {
    const allowed = this.reflector.getAllAndOverride<UserType[] | undefined>(
      ROLES_KEY,
      [ctx.getHandler(), ctx.getClass()],
    );
    if (!allowed || allowed.length === 0) return true;

    const req = ctx
      .switchToHttp()
      .getRequest<{ user?: { userType?: UserType } }>();
    const userType = req.user?.userType;
    if (userType && allowed.includes(userType)) return true;

    throw new ForbiddenException({ ...FORBIDDEN_ROLE_RESPONSE });
  }
}
