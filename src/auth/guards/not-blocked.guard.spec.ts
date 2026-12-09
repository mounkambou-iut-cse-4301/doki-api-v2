import { ForbiddenException, UnauthorizedException } from '@nestjs/common';
import { NotBlockedGuard } from './not-blocked.guard';

describe('NotBlockedGuard', () => {
  const ctx = (user?: { sub?: number }) =>
    ({ switchToHttp: () => ({ getRequest: () => ({ user }) }) }) as any;
  const prisma = { user: { findUnique: jest.fn() } };
  const guard = new NotBlockedGuard(prisma as any);

  it('lets an active account through, even if not verified', async () => {
    prisma.user.findUnique.mockResolvedValue({ isBlock: false });
    await expect(guard.canActivate(ctx({ sub: 1 }))).resolves.toBe(true);
  });

  it('refuses a blocked account with 403', async () => {
    prisma.user.findUnique.mockResolvedValue({ isBlock: true });
    await expect(guard.canActivate(ctx({ sub: 1 }))).rejects.toMatchObject({
      status: 403,
      response: {
        message: 'Votre compte est bloqué.',
        messageE: 'Your account is blocked.',
      },
    });
    await expect(guard.canActivate(ctx({ sub: 1 }))).rejects.toBeInstanceOf(
      ForbiddenException,
    );
  });

  it('refuses an unknown user or a request without JWT (401)', async () => {
    prisma.user.findUnique.mockResolvedValue(null);
    await expect(guard.canActivate(ctx({ sub: 9 }))).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
    await expect(guard.canActivate(ctx(undefined))).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
  });
});
