// src/auth/guards/not-blocked.guard.ts
import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { PrismaService } from 'src/prisma/prisma.service';

export const BLOCKED_ACCOUNT_RESPONSE = {
  message: 'Votre compte est bloqué.',
  messageE: 'Your account is blocked.',
};

/**
 * À placer après JwtAuthGuard : refuse un compte bloqué (403), sans exiger que le
 * compte soit vérifié (contrairement à ActiveAndVerifiedGuard).
 */
@Injectable()
export class NotBlockedGuard implements CanActivate {
  constructor(private readonly prisma: PrismaService) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const req = ctx.switchToHttp().getRequest<{ user?: { sub?: number } }>();
    const userId = req.user?.sub;
    if (!userId) throw new UnauthorizedException();

    const user = await this.prisma.user.findUnique({
      where: { userId },
      select: { isBlock: true },
    });
    if (!user) throw new UnauthorizedException();
    if (user.isBlock)
      throw new ForbiddenException({ ...BLOCKED_ACCOUNT_RESPONSE });
    return true;
  }
}
