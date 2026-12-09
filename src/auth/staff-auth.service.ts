// src/auth/staff-auth.service.ts
// Connexion admin / hôpital : mot de passe -> code OTP par email -> token (8h, claim otp).
import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import * as bcrypt from 'bcryptjs';
import { randomInt, randomUUID } from 'crypto';
import { LoginScope, UserType } from 'generated/prisma';
import { PrismaService } from 'src/prisma/prisma.service';
import { EmailService } from 'src/utils/email.service';
import { AuthService, USER_AUTH_INCLUDE } from './auth.service';
import {
  LOGIN_OTP_RESEND_DELAY_SECONDS,
  LOGIN_OTP_TTL_SECONDS,
  MAX_LOGIN_OTP_ATTEMPTS,
  MAX_LOGIN_OTP_RESENDS,
  SCOPE_USER_TYPES,
  STAFF_RESPONSES,
  staffTokenTtl,
} from './staff-auth.constants';
import {
  ResendLoginOtpDto,
  StaffLoginDto,
  VerifyLoginOtpDto,
} from './dto/staff-login.dto';

// Comparaison factice quand aucun compte ne correspond : temps de réponse homogène.
const DUMMY_HASH = bcrypt.hashSync('dummy-password-for-timing', 10);

export function maskEmail(email: string): string {
  const [local, domain] = email.split('@');
  if (!domain) return '***';
  return `${local.slice(0, 1)}***@${domain}`;
}

@Injectable()
export class StaffAuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly email: EmailService,
    private readonly auth: AuthService,
  ) {}

  /** Étape 1 : vérifie le mot de passe, envoie un code par email, renvoie un challengeId. */
  async login(scope: LoginScope, dto: StaffLoginDto) {
    const phone = dto.phone.trim();
    const candidates = await this.prisma.user.findMany({
      where: { phone, userType: { in: SCOPE_USER_TYPES[scope] } },
    });

    const matches: typeof candidates = [];
    for (const candidate of candidates) {
      if (await bcrypt.compare(dto.password, candidate.password)) {
        matches.push(candidate);
      }
    }
    if (candidates.length === 0) await bcrypt.compare(dto.password, DUMMY_HASH);

    // Même téléphone en ADMIN et SUPERADMIN avec le même mot de passe : SUPERADMIN prioritaire
    const user =
      matches.find((u) => u.userType === UserType.SUPERADMIN) ?? matches[0];
    if (!user) {
      throw new UnauthorizedException({
        ...STAFF_RESPONSES.invalidCredentials,
      });
    }
    this.assertActive(user);

    const otp = randomInt(100000, 1000000).toString();
    const challengeId = randomUUID();
    const now = new Date();

    await this.prisma.$transaction([
      // Un seul défi actif par compte et par espace
      this.prisma.loginOtp.updateMany({
        where: { userId: user.userId, scope, usedAt: null },
        data: { usedAt: now },
      }),
      this.prisma.loginOtp.create({
        data: {
          challengeId,
          userId: user.userId,
          scope,
          otpHash: await bcrypt.hash(otp, 10),
          expiresAt: new Date(now.getTime() + LOGIN_OTP_TTL_SECONDS * 1000),
          lastSentAt: now,
        },
      }),
    ]);

    await this.sendCodeOrFail(challengeId, user.email, otp);

    return {
      ...STAFF_RESPONSES.codeSent,
      challengeId,
      email: maskEmail(user.email),
      expiresInSeconds: LOGIN_OTP_TTL_SECONDS,
    };
  }

  /** Étape 2 : vérifie le code et renvoie la réponse de connexion habituelle. */
  async verify(scope: LoginScope, dto: VerifyLoginOtpDto) {
    const challenge = await this.findActiveChallenge(scope, dto.challengeId);

    const ok = await bcrypt.compare(dto.otp, challenge.otpHash);
    if (!ok) {
      const attempts = challenge.attempts + 1;
      await this.prisma.loginOtp.update({
        where: { id: challenge.id },
        data: {
          attempts,
          ...(attempts >= MAX_LOGIN_OTP_ATTEMPTS ? { usedAt: new Date() } : {}),
        },
      });
      throw new UnauthorizedException({ ...STAFF_RESPONSES.wrongCode });
    }

    await this.prisma.loginOtp.update({
      where: { id: challenge.id },
      data: { usedAt: new Date() },
    });

    const user = await this.prisma.user.findUnique({
      where: { userId: challenge.userId },
      include: USER_AUTH_INCLUDE,
    });
    if (!user || !SCOPE_USER_TYPES[scope].includes(user.userType)) {
      throw new BadRequestException({ ...STAFF_RESPONSES.invalidOrExpired });
    }
    this.assertActive(user);

    return this.auth.buildAuthResponse(user, {
      expiresIn: staffTokenTtl(),
      extraClaims: { otp: true },
    });
  }

  /** Renvoie un nouveau code pour le même défi (1 min d'attente, 3 renvois maximum). */
  async resend(scope: LoginScope, dto: ResendLoginOtpDto) {
    const challenge = await this.findActiveChallenge(scope, dto.challengeId);

    if (challenge.resendCount >= MAX_LOGIN_OTP_RESENDS) {
      throw new BadRequestException({ ...STAFF_RESPONSES.tooManyResends });
    }
    const now = new Date();
    if (
      now.getTime() - challenge.lastSentAt.getTime() <
      LOGIN_OTP_RESEND_DELAY_SECONDS * 1000
    ) {
      throw new BadRequestException({ ...STAFF_RESPONSES.resendTooSoon });
    }

    const user = await this.prisma.user.findUnique({
      where: { userId: challenge.userId },
    });
    if (!user) {
      throw new BadRequestException({ ...STAFF_RESPONSES.invalidOrExpired });
    }

    const otp = randomInt(100000, 1000000).toString();
    await this.prisma.loginOtp.update({
      where: { id: challenge.id },
      data: {
        otpHash: await bcrypt.hash(otp, 10),
        attempts: 0,
        resendCount: challenge.resendCount + 1,
        lastSentAt: now,
        expiresAt: new Date(now.getTime() + LOGIN_OTP_TTL_SECONDS * 1000),
      },
    });

    await this.sendCodeOrFail(challenge.challengeId, user.email, otp);

    return {
      ...STAFF_RESPONSES.codeResent,
      challengeId: challenge.challengeId,
      email: maskEmail(user.email),
      expiresInSeconds: LOGIN_OTP_TTL_SECONDS,
    };
  }

  private async findActiveChallenge(scope: LoginScope, challengeId: string) {
    const challenge = await this.prisma.loginOtp.findUnique({
      where: { challengeId },
    });
    if (
      !challenge ||
      challenge.scope !== scope ||
      challenge.usedAt ||
      challenge.expiresAt.getTime() <= Date.now() ||
      challenge.attempts >= MAX_LOGIN_OTP_ATTEMPTS
    ) {
      throw new BadRequestException({ ...STAFF_RESPONSES.invalidOrExpired });
    }
    return challenge;
  }

  private assertActive(user: { isBlock: boolean; isVerified: boolean }) {
    if (user.isBlock) {
      throw new ForbiddenException({ ...STAFF_RESPONSES.blocked });
    }
    if (!user.isVerified) {
      throw new ForbiddenException({ ...STAFF_RESPONSES.notVerified });
    }
  }

  private async sendCodeOrFail(challengeId: string, to: string, otp: string) {
    const minutes = LOGIN_OTP_TTL_SECONDS / 60;
    const sent = await this.email.sendEmail(
      'Code de connexion Dokita / Dokita sign-in code',
      `FR: Votre code de connexion est ${otp}. Il expire dans ${minutes} minutes. ` +
        `Si vous n'êtes pas à l'origine de cette connexion, changez votre mot de passe.\n` +
        `EN: Your sign-in code is ${otp}. It expires in ${minutes} minutes. ` +
        `If you did not try to sign in, change your password.`,
      to,
    );
    if (!sent) {
      await this.prisma.loginOtp.updateMany({
        where: { challengeId },
        data: { usedAt: new Date() },
      });
      throw new ServiceUnavailableException({ ...STAFF_RESPONSES.emailFailed });
    }
  }
}
