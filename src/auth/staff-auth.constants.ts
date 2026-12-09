// src/auth/staff-auth.constants.ts
// Connexion admin / hôpital en deux étapes (mot de passe puis code OTP par email).
import { LoginScope, UserType } from 'generated/prisma';

/** Comptes qui se connectent via /auth/admin/* ou /auth/hopital/* (jamais les applis mobiles). */
export const STAFF_USER_TYPES: UserType[] = [
  UserType.ADMIN,
  UserType.SUPERADMIN,
  UserType.HOPITAL,
];

export const SCOPE_USER_TYPES: Record<LoginScope, UserType[]> = {
  ADMIN: [UserType.ADMIN, UserType.SUPERADMIN],
  HOPITAL: [UserType.HOPITAL],
};

export const LOGIN_OTP_TTL_SECONDS = 5 * 60;
export const MAX_LOGIN_OTP_ATTEMPTS = 5;
export const MAX_LOGIN_OTP_RESENDS = 3;
export const LOGIN_OTP_RESEND_DELAY_SECONDS = 60;

/**
 * Bascule de la phase 3c, à activer APRÈS le déploiement des nouveaux fronts :
 * - /auth/login refuse les comptes admin / hôpital ;
 * - un token admin / hôpital sans vérification OTP est refusé (401).
 */
export function isStaffOtpRequired(): boolean {
  return process.env.STAFF_OTP_REQUIRED === 'true';
}

/** Durée des tokens admin / hôpital (STAFF_TOKEN_TTL, défaut 8h). */
export function staffTokenTtl(): string {
  return process.env.STAFF_TOKEN_TTL || '8h';
}

export const USE_STAFF_LOGIN_RESPONSE = {
  message:
    "Connectez-vous depuis l'espace administrateur ou hôpital (code envoyé par email).",
  messageE:
    'Please sign in from the admin or hospital portal (code sent by email).',
};

export const STAFF_RESPONSES = {
  invalidCredentials: {
    message: 'Identifiants invalides.',
    messageE: 'Invalid credentials.',
  },
  blocked: {
    message: 'Votre compte est bloqué.',
    messageE: 'Your account is blocked.',
  },
  notVerified: {
    message: "Votre compte n'est pas vérifié.",
    messageE: 'Your account is not verified.',
  },
  codeSent: {
    message: 'Code envoyé par email.',
    messageE: 'Code sent by email.',
  },
  codeResent: {
    message: 'Nouveau code envoyé par email.',
    messageE: 'New code sent by email.',
  },
  emailFailed: {
    message: "Impossible d'envoyer le code par email. Réessayez.",
    messageE: 'Could not send the code by email. Please try again.',
  },
  invalidOrExpired: {
    message: 'Code invalide ou expiré. Reconnectez-vous.',
    messageE: 'Invalid or expired code. Please sign in again.',
  },
  wrongCode: {
    message: 'Code incorrect.',
    messageE: 'Incorrect code.',
  },
  resendTooSoon: {
    message: 'Patientez une minute avant de demander un nouveau code.',
    messageE: 'Please wait a minute before requesting a new code.',
  },
  tooManyResends: {
    message: 'Trop de renvois de code. Reconnectez-vous.',
    messageE: 'Too many code resends. Please sign in again.',
  },
};
