// src/auth/decorators/api-staff-auth.decorator.ts
// Documentation Swagger de la connexion admin / hôpital (exemples recopiés des tests).
import { applyDecorators } from '@nestjs/common';
import { ApiBody, ApiOperation, ApiResponse } from '@nestjs/swagger';
import {
  ResendLoginOtpDto,
  StaffLoginDto,
  VerifyLoginOtpDto,
} from '../dto/staff-login.dto';
import { STAFF_RESPONSES } from '../staff-auth.constants';
import { TOO_MANY_REQUESTS_RESPONSE } from 'src/security/throttling';

const CHALLENGE_ID = '6f1c2b8e-3d4a-4f5b-9c7d-1e2f3a4b5c6d';
const SPACE_LABEL = { admin: 'administrateur', hopital: 'hôpital' } as const;
type Space = keyof typeof SPACE_LABEL;

const r400Validation = ApiResponse({
  status: 400,
  description: 'Body invalide (validation).',
  schema: {
    example: {
      message: ['phone should not be empty'],
      error: 'Bad Request',
      statusCode: 400,
    },
  },
});
const r429 = ApiResponse({
  status: 429,
  description: 'Trop de tentatives (rate limiting).',
  schema: { example: TOO_MANY_REQUESTS_RESPONSE },
});
const r403 = ApiResponse({
  status: 403,
  description: 'Compte bloqué ou non vérifié.',
  schema: { example: STAFF_RESPONSES.blocked },
});
const r503 = ApiResponse({
  status: 503,
  description: "L'email contenant le code n'a pas pu être envoyé.",
  schema: { example: STAFF_RESPONSES.emailFailed },
});
const challengeExample = (base: { message: string; messageE: string }) => ({
  ...base,
  challengeId: CHALLENGE_ID,
  email: 'a***@dokita.com',
  expiresInSeconds: 300,
});

export function ApiStaffLogin(space: Space) {
  return applyDecorators(
    ApiOperation({
      summary: `Connexion ${SPACE_LABEL[space]} — étape 1 : téléphone + mot de passe`,
      description:
        "Le type de compte est déterminé par l'API. Envoie un code à 6 chiffres par email " +
        '(valable 5 min) et renvoie un challengeId à utiliser à l’étape 2. Aucun token ici.',
    }),
    ApiBody({
      type: StaffLoginDto,
      examples: {
        connexion: {
          value: { phone: '+237690000000', password: 'MotDePasse123' },
        },
      },
    }),
    ApiResponse({
      status: 201,
      description: 'Code envoyé par email.',
      schema: { example: challengeExample(STAFF_RESPONSES.codeSent) },
    }),
    r400Validation,
    ApiResponse({
      status: 401,
      description: 'Téléphone ou mot de passe incorrect.',
      schema: { example: STAFF_RESPONSES.invalidCredentials },
    }),
    r403,
    r429,
    r503,
  );
}

export function ApiStaffVerifyOtp(space: Space) {
  return applyDecorators(
    ApiOperation({
      summary: `Connexion ${SPACE_LABEL[space]} — étape 2 : code reçu par email`,
      description:
        'Renvoie le même format que /auth/login (token, user, roles, permissions). ' +
        'Token valable 8 h (STAFF_TOKEN_TTL). 5 codes erronés invalident le défi.',
    }),
    ApiBody({
      type: VerifyLoginOtpDto,
      examples: {
        code: { value: { challengeId: CHALLENGE_ID, otp: '482913' } },
      },
    }),
    ApiResponse({
      status: 201,
      description: 'Connexion réussie.',
      schema: {
        example: {
          message: 'Connexion réussie.',
          messageE: 'Login successful.',
          token: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...',
          user: {
            userId: 1,
            firstName: 'Awa',
            userType: 'ADMIN',
            roles: [],
            permissions: [],
          },
          roles: [],
          permissions: [],
        },
      },
    }),
    ApiResponse({
      status: 400,
      description:
        'Défi inconnu, expiré, déjà utilisé ou trop de codes erronés.',
      schema: { example: STAFF_RESPONSES.invalidOrExpired },
    }),
    ApiResponse({
      status: 401,
      description: 'Code incorrect.',
      schema: { example: STAFF_RESPONSES.wrongCode },
    }),
    r403,
    r429,
  );
}

export function ApiStaffResendOtp(space: Space) {
  return applyDecorators(
    ApiOperation({
      summary: `Connexion ${SPACE_LABEL[space]} — renvoyer le code`,
      description:
        '1 minute minimum entre deux envois, 3 renvois maximum par défi.',
    }),
    ApiBody({
      type: ResendLoginOtpDto,
      examples: { renvoi: { value: { challengeId: CHALLENGE_ID } } },
    }),
    ApiResponse({
      status: 201,
      description: 'Nouveau code envoyé.',
      schema: { example: challengeExample(STAFF_RESPONSES.codeResent) },
    }),
    ApiResponse({
      status: 400,
      description:
        'Défi invalide/expiré, renvoi trop rapproché ou trop de renvois.',
      schema: { example: STAFF_RESPONSES.resendTooSoon },
    }),
    r429,
    r503,
  );
}
