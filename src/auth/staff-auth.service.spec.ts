import {
  BadRequestException,
  ForbiddenException,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import * as bcrypt from 'bcryptjs';
import { LoginScope, UserType } from 'generated/prisma';
import { maskEmail, StaffAuthService } from './staff-auth.service';
import {
  MAX_LOGIN_OTP_ATTEMPTS,
  MAX_LOGIN_OTP_RESENDS,
  STAFF_RESPONSES,
} from './staff-auth.constants';

const PASSWORD = 'MotDePasse123';
const CHALLENGE_ID = '6f1c2b8e-3d4a-4f5b-9c7d-1e2f3a4b5c6d';

describe('StaffAuthService', () => {
  let passwordHash: string;
  let prisma: any;
  let email: { sendEmail: jest.Mock };
  let auth: { buildAuthResponse: jest.Mock };
  let service: StaffAuthService;

  const staffUser = (over: Record<string, unknown> = {}) => ({
    userId: 1,
    phone: '+237690000000',
    email: 'awa@dokita.com',
    password: passwordHash,
    userType: UserType.ADMIN,
    isBlock: false,
    isVerified: true,
    ...over,
  });

  const challenge = async (over: Record<string, unknown> = {}) => ({
    id: 10,
    challengeId: CHALLENGE_ID,
    userId: 1,
    scope: LoginScope.ADMIN,
    otpHash: await bcrypt.hash('123456', 4),
    expiresAt: new Date(Date.now() + 60_000),
    attempts: 0,
    resendCount: 0,
    lastSentAt: new Date(Date.now() - 120_000),
    usedAt: null,
    ...over,
  });

  beforeAll(async () => {
    passwordHash = await bcrypt.hash(PASSWORD, 4);
  });

  beforeEach(() => {
    prisma = {
      user: { findMany: jest.fn(), findUnique: jest.fn() },
      loginOtp: {
        create: jest.fn((args: unknown) => args),
        updateMany: jest.fn((args: unknown) => args),
        update: jest.fn(),
        findUnique: jest.fn(),
      },
      $transaction: jest.fn((ops: unknown[]) => Promise.all(ops)),
    };
    email = { sendEmail: jest.fn().mockResolvedValue(true) };
    auth = {
      buildAuthResponse: jest.fn().mockResolvedValue({ token: 'jwt' }),
    };
    service = new StaffAuthService(prisma, email as any, auth as any);
  });

  describe('login', () => {
    const dto = { phone: ' +237690000000 ', password: PASSWORD };

    it('searches only the account types of the space', async () => {
      prisma.user.findMany.mockResolvedValue([]);
      await expect(service.login(LoginScope.HOPITAL, dto)).rejects.toThrow(
        UnauthorizedException,
      );
      expect(prisma.user.findMany).toHaveBeenCalledWith({
        where: {
          phone: '+237690000000',
          userType: { in: [UserType.HOPITAL] },
        },
      });
    });

    it('returns 401 with a generic message for a wrong password', async () => {
      prisma.user.findMany.mockResolvedValue([staffUser()]);
      await expect(
        service.login(LoginScope.ADMIN, { ...dto, password: 'faux' }),
      ).rejects.toMatchObject({
        response: STAFF_RESPONSES.invalidCredentials,
      });
      expect(email.sendEmail).not.toHaveBeenCalled();
    });

    it('returns 403 for a blocked or unverified account', async () => {
      prisma.user.findMany.mockResolvedValue([staffUser({ isBlock: true })]);
      await expect(service.login(LoginScope.ADMIN, dto)).rejects.toThrow(
        ForbiddenException,
      );
      prisma.user.findMany.mockResolvedValue([
        staffUser({ isVerified: false }),
      ]);
      await expect(service.login(LoginScope.ADMIN, dto)).rejects.toThrow(
        ForbiddenException,
      );
    });

    it('creates a challenge, emails a 6-digit code and returns no token', async () => {
      prisma.user.findMany.mockResolvedValue([staffUser()]);

      const res = await service.login(LoginScope.ADMIN, dto);

      expect(res).toEqual({
        ...STAFF_RESPONSES.codeSent,
        challengeId: expect.any(String),
        email: 'a***@dokita.com',
        expiresInSeconds: 300,
      });
      expect(res).not.toHaveProperty('token');
      expect(prisma.loginOtp.updateMany).toHaveBeenCalledWith({
        where: { userId: 1, scope: LoginScope.ADMIN, usedAt: null },
        data: { usedAt: expect.any(Date) },
      });
      const created = prisma.loginOtp.create.mock.calls[0][0].data;
      expect(created.challengeId).toBe(res.challengeId);
      const body: string = email.sendEmail.mock.calls[0][1];
      const code = /\b(\d{6})\b/.exec(body)![1];
      expect(await bcrypt.compare(code, created.otpHash)).toBe(true);
      expect(email.sendEmail.mock.calls[0][2]).toBe('awa@dokita.com');
    });

    it('prefers SUPERADMIN when the same phone exists as ADMIN and SUPERADMIN', async () => {
      prisma.user.findMany.mockResolvedValue([
        staffUser({ userId: 1, userType: UserType.ADMIN }),
        staffUser({ userId: 2, userType: UserType.SUPERADMIN }),
      ]);
      await service.login(LoginScope.ADMIN, dto);
      expect(prisma.loginOtp.create.mock.calls[0][0].data.userId).toBe(2);
    });

    it('returns 503 and invalidates the challenge when the email fails', async () => {
      prisma.user.findMany.mockResolvedValue([staffUser()]);
      email.sendEmail.mockResolvedValue(false);

      await expect(service.login(LoginScope.ADMIN, dto)).rejects.toThrow(
        ServiceUnavailableException,
      );
      const challengeId = prisma.loginOtp.create.mock.calls[0][0].data
        .challengeId as string;
      expect(prisma.loginOtp.updateMany).toHaveBeenLastCalledWith({
        where: { challengeId },
        data: { usedAt: expect.any(Date) },
      });
    });
  });

  describe('verify', () => {
    const dto = { challengeId: CHALLENGE_ID, otp: '123456' };

    it.each([
      ['unknown', null],
      ['other space', { scope: LoginScope.HOPITAL }],
      ['already used', { usedAt: new Date() }],
      ['expired', { expiresAt: new Date(Date.now() - 1000) }],
      ['too many attempts', { attempts: MAX_LOGIN_OTP_ATTEMPTS }],
    ])('returns 400 for a %s challenge', async (_label, over) => {
      prisma.loginOtp.findUnique.mockResolvedValue(
        over === null ? null : await challenge(over),
      );
      await expect(service.verify(LoginScope.ADMIN, dto)).rejects.toMatchObject(
        { response: STAFF_RESPONSES.invalidOrExpired },
      );
    });

    it('returns 401 and counts the attempt for a wrong code', async () => {
      prisma.loginOtp.findUnique.mockResolvedValue(await challenge());
      await expect(
        service.verify(LoginScope.ADMIN, { ...dto, otp: '000000' }),
      ).rejects.toMatchObject({ response: STAFF_RESPONSES.wrongCode });
      expect(prisma.loginOtp.update).toHaveBeenCalledWith({
        where: { id: 10 },
        data: { attempts: 1 },
      });
    });

    it('invalidates the challenge on the last allowed wrong code', async () => {
      prisma.loginOtp.findUnique.mockResolvedValue(
        await challenge({ attempts: MAX_LOGIN_OTP_ATTEMPTS - 1 }),
      );
      await expect(
        service.verify(LoginScope.ADMIN, { ...dto, otp: '000000' }),
      ).rejects.toThrow(UnauthorizedException);
      expect(prisma.loginOtp.update).toHaveBeenCalledWith({
        where: { id: 10 },
        data: { attempts: MAX_LOGIN_OTP_ATTEMPTS, usedAt: expect.any(Date) },
      });
    });

    it('marks the challenge used and returns an 8h token with the otp claim', async () => {
      prisma.loginOtp.findUnique.mockResolvedValue(await challenge());
      const user = staffUser({ roles: [] });
      prisma.user.findUnique.mockResolvedValue(user);

      const res = await service.verify(LoginScope.ADMIN, dto);

      expect(res).toEqual({ token: 'jwt' });
      expect(prisma.loginOtp.update).toHaveBeenCalledWith({
        where: { id: 10 },
        data: { usedAt: expect.any(Date) },
      });
      expect(auth.buildAuthResponse).toHaveBeenCalledWith(user, {
        expiresIn: '8h',
        extraClaims: { otp: true },
      });
    });

    it('refuses a user whose type no longer matches the space (400)', async () => {
      prisma.loginOtp.findUnique.mockResolvedValue(await challenge());
      prisma.user.findUnique.mockResolvedValue(
        staffUser({ userType: UserType.PATIENT }),
      );
      await expect(service.verify(LoginScope.ADMIN, dto)).rejects.toThrow(
        BadRequestException,
      );
      expect(auth.buildAuthResponse).not.toHaveBeenCalled();
    });
  });

  describe('resend', () => {
    const dto = { challengeId: CHALLENGE_ID };

    it('returns 400 when asked again within a minute', async () => {
      prisma.loginOtp.findUnique.mockResolvedValue(
        await challenge({ lastSentAt: new Date() }),
      );
      await expect(service.resend(LoginScope.ADMIN, dto)).rejects.toMatchObject(
        { response: STAFF_RESPONSES.resendTooSoon },
      );
    });

    it('returns 400 after the maximum number of resends', async () => {
      prisma.loginOtp.findUnique.mockResolvedValue(
        await challenge({ resendCount: MAX_LOGIN_OTP_RESENDS }),
      );
      await expect(service.resend(LoginScope.ADMIN, dto)).rejects.toMatchObject(
        { response: STAFF_RESPONSES.tooManyResends },
      );
    });

    it('sends a new code and resets the attempts', async () => {
      prisma.loginOtp.findUnique.mockResolvedValue(
        await challenge({ attempts: 3, resendCount: 1 }),
      );
      prisma.user.findUnique.mockResolvedValue(staffUser());

      const res = await service.resend(LoginScope.ADMIN, dto);

      expect(res).toEqual({
        ...STAFF_RESPONSES.codeResent,
        challengeId: CHALLENGE_ID,
        email: 'a***@dokita.com',
        expiresInSeconds: 300,
      });
      const data = prisma.loginOtp.update.mock.calls[0][0].data;
      expect(data).toMatchObject({ attempts: 0, resendCount: 2 });
      const code = /\b(\d{6})\b/.exec(email.sendEmail.mock.calls[0][1])![1];
      expect(await bcrypt.compare(code, data.otpHash)).toBe(true);
    });
  });

  it('masks the email address', () => {
    expect(maskEmail('awa@dokita.com')).toBe('a***@dokita.com');
    expect(maskEmail('invalide')).toBe('***');
  });
});
