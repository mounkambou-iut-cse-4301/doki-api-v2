import { applyDecorators, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiResponse } from '@nestjs/swagger';
import { JwtAuthGuard } from '../guards/jwt-auth.guard';
import {
  BLOCKED_ACCOUNT_RESPONSE,
  NotBlockedGuard,
} from '../guards/not-blocked.guard';

/**
 * Token JWT obligatoire, compte bloqué refusé ; tout type d'utilisateur, vérifié ou non.
 * Se place sur une classe ou une route. Documente 401 et 403 dans Swagger.
 */
export function Authenticated() {
  return applyDecorators(
    ApiBearerAuth('JWT-auth'),
    UseGuards(JwtAuthGuard, NotBlockedGuard),
    ApiResponse({
      status: 401,
      description: 'Token absent, invalide ou expiré',
      schema: { example: { message: 'Unauthorized', statusCode: 401 } },
    }),
    ApiResponse({
      status: 403,
      description: 'Compte bloqué',
      schema: { example: BLOCKED_ACCOUNT_RESPONSE },
    }),
  );
}
