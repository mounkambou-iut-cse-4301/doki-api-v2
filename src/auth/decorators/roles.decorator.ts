// src/auth/decorators/roles.decorator.ts
import { applyDecorators, SetMetadata, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiResponse } from '@nestjs/swagger';
import { UserType } from 'generated/prisma';
import { JwtAuthGuard } from '../guards/jwt-auth.guard';
import { ActiveAndVerifiedGuard } from '../guards/active-verified.guard';
import { RolesGuard } from '../guards/roles.guard';
import {
  ADMIN_USER_TYPES,
  FORBIDDEN_ROLE_RESPONSE,
  ROLES_KEY,
} from '../roles.constants';

/** Types d'utilisateur (userType du JWT) autorisés sur la route. */
export const Roles = (...types: UserType[]) => SetMetadata(ROLES_KEY, types);

/**
 * Route réservée à des types d'utilisateur : JWT valide, compte actif et vérifié,
 * userType autorisé. Documente 401 et 403 dans Swagger.
 */
export function RequireUserTypes(...types: UserType[]) {
  return applyDecorators(
    ApiBearerAuth('JWT-auth'),
    UseGuards(JwtAuthGuard, ActiveAndVerifiedGuard, RolesGuard),
    Roles(...types),
    ApiResponse({
      status: 401,
      description: 'Token absent, invalide ou expiré.',
      schema: { example: { message: 'Unauthorized', statusCode: 401 } },
    }),
    ApiResponse({
      status: 403,
      description:
        "Type d'utilisateur non autorisé, compte bloqué ou non vérifié.",
      schema: { example: { ...FORBIDDEN_ROLE_RESPONSE } },
    }),
  );
}

/** Route réservée aux administrateurs (ADMIN, SUPERADMIN). */
export const AdminOnly = () => RequireUserTypes(...ADMIN_USER_TYPES);
