// src/security/throttling.ts
// Rate limiting compatible avec les applis mobiles en production :
// - "default" : limite large par IP (beaucoup d'utilisateurs mobiles partagent une IP opérateur) ;
// - "auth" / "authAccount" : limites strictes, uniquement sur les routes marquées @AuthThrottle(),
//   par IP + identifiant (téléphone/email) et par identifiant seul (contre la force brute répartie).
import {
  ExecutionContext,
  HttpException,
  HttpStatus,
  Injectable,
  SetMetadata,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerOptions } from '@nestjs/throttler';

export const AUTH_THROTTLE_KEY = 'authThrottle';
export const MINUTE = 60_000;

export const TOO_MANY_REQUESTS_RESPONSE = {
  message: 'Trop de tentatives. Réessayez dans quelques minutes.',
  messageE: 'Too many attempts. Please try again in a few minutes.',
};

/** Active les limites strictes "auth" et "authAccount" sur la route. */
export const AuthThrottle = () => SetMetadata(AUTH_THROTTLE_KEY, true);

const reflector = new Reflector();

function isAuthRoute(ctx: ExecutionContext): boolean {
  return (
    reflector.getAllAndOverride<boolean>(AUTH_THROTTLE_KEY, [
      ctx.getHandler(),
      ctx.getClass(),
    ]) === true
  );
}

function ipOf(req: Record<string, any>): string {
  const { ip, socket } = req as {
    ip?: string;
    socket?: { remoteAddress?: string };
  };
  return ip ?? socket?.remoteAddress ?? 'unknown';
}

/** Identifiant de compte visé par une requête d'authentification. */
export function identifierOf(req: Record<string, any>): string {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const value = body.phone ?? body.email ?? body.challengeId ?? '';
  return String(value as string)
    .trim()
    .toLowerCase()
    .slice(0, 120);
}

const envNumber = (key: string, fallback: number) => () => {
  const n = Number(process.env[key]);
  return Number.isFinite(n) && n > 0 ? n : fallback;
};

export const THROTTLERS: ThrottlerOptions[] = [
  {
    name: 'default',
    ttl: MINUTE,
    limit: envNumber('THROTTLE_GLOBAL_LIMIT', 600),
    getTracker: ipOf,
  },
  {
    name: 'auth',
    ttl: MINUTE,
    limit: 5,
    skipIf: (ctx) => !isAuthRoute(ctx),
    getTracker: (req) => `${ipOf(req)}|${identifierOf(req)}`,
  },
  {
    name: 'authAccount',
    ttl: 15 * MINUTE,
    limit: 20,
    skipIf: (ctx) => !isAuthRoute(ctx),
    getTracker: (req) => identifierOf(req) || ipOf(req),
  },
];

/** Même garde que ThrottlerGuard, avec une réponse 429 au format { message, messageE }. */
@Injectable()
export class AppThrottlerGuard extends ThrottlerGuard {
  // eslint-disable-next-line @typescript-eslint/require-await
  protected async throwThrottlingException(): Promise<void> {
    throw new HttpException(
      { ...TOO_MANY_REQUESTS_RESPONSE },
      HttpStatus.TOO_MANY_REQUESTS,
    );
  }
}
