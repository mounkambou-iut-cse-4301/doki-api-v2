import { Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PassportStrategy } from '@nestjs/passport';
import { ExtractJwt, Strategy } from 'passport-jwt';
import { UserType } from 'generated/prisma';
import { isStaffOtpRequired, STAFF_USER_TYPES } from './staff-auth.constants';

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  constructor(config: ConfigService) {
    super({
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      ignoreExpiration: false,
      // getOrThrow : l'API refuse de démarrer sans JWT_SECRET (aucun secret par défaut)
      secretOrKey: config.getOrThrow<string>('JWT_SECRET'),
    });
  }
  validate(payload: {
    userType?: UserType;
    otp?: boolean;
    [k: string]: unknown;
  }) {
    // payload = { sub, phone, userType, email[, otp] }
    // Bascule (STAFF_OTP_REQUIRED=true) : un compte admin / hôpital doit avoir validé l'OTP
    if (
      isStaffOtpRequired() &&
      payload.userType &&
      STAFF_USER_TYPES.includes(payload.userType) &&
      payload.otp !== true
    ) {
      throw new UnauthorizedException({
        message: 'Session expirée. Reconnectez-vous.',
        messageE: 'Session expired. Please sign in again.',
      });
    }
    return payload;
  }
}
