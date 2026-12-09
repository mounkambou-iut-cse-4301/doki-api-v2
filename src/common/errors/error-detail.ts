// src/common/errors/error-detail.ts
// Détail d'erreur renvoyé au client sans fuite d'information interne :
// - exception Nest volontaire (NotFoundException…) : son message, inchangé ;
// - toute autre erreur (Prisma, bug, service externe) : journalisée côté serveur,
//   le client reçoit un texte générique. Statuts et clés de réponse inchangés.
import { HttpException, Logger } from '@nestjs/common';

const logger = new Logger('UnexpectedError');

export const INTERNAL_ERROR_DETAIL = {
  fr: 'erreur interne',
  en: 'internal error',
} as const;

export function errorDetail(error: unknown, lang: 'fr' | 'en' = 'fr'): string {
  if (error instanceof HttpException) return error.message;
  if (lang === 'fr') {
    logger.error(
      error instanceof Error ? (error.stack ?? error.message) : String(error),
    );
  }
  return INTERNAL_ERROR_DETAIL[lang];
}
