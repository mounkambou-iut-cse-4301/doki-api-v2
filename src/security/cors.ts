// src/security/cors.ts
// Origines navigateur autorisées (CORS_ORIGINS). Le CORS ne concerne que les navigateurs :
// les applis mobiles natives n'envoient pas d'Origin et passent toujours.
import { Logger } from '@nestjs/common';

const logger = new Logger('CORS');
const warnedOrigins = new Set<string>();

const normalize = (value: string) =>
  value
    .trim()
    .replace(/^["']+|["']+$/g, '')
    .replace(/\/+$/, '')
    .toLowerCase();

/**
 * Lit CORS_ORIGINS en tolérant les erreurs de saisie courantes : séparateurs « , » « ; » ou
 * espaces, guillemets, « / » final. Une entrée sans schéma (localhost:5173) vaut pour http et https.
 */
export function parseCorsOrigins(raw: string | undefined): string[] {
  return (raw ?? '')
    .split(/[\s,;]+/)
    .map(normalize)
    .filter(Boolean);
}

/**
 * - requête sans Origin (applis mobiles, serveur à serveur) : toujours acceptée ;
 * - CORS_ORIGINS vide ou absent : toute origine acceptée (comportement historique).
 */
export function isCorsOriginAllowed(
  origin: string | undefined,
  allowList = process.env.CORS_ORIGINS,
): boolean {
  if (!origin) return true;
  const allowed = parseCorsOrigins(allowList);
  if (allowed.length === 0) return true;
  const o = normalize(origin);
  const withoutScheme = o.replace(/^https?:\/\//, '');
  return allowed.some((a) => a === o || a === withoutScheme);
}

/** Callback pour app.enableCors : signale une seule fois chaque origine refusée. */
export function corsOriginCallback(
  origin: string | undefined,
  callback: (err: Error | null, allow?: boolean) => void,
): void {
  const allowed = isCorsOriginAllowed(origin);
  if (!allowed && origin && !warnedOrigins.has(origin)) {
    warnedOrigins.add(origin);
    logger.warn(
      `Origine refusée : ${origin}. Ajoutez-la à CORS_ORIGINS si c'est un front légitime.`,
    );
  }
  callback(null, allowed);
}

/** Affiche au démarrage ce que l'API a compris de CORS_ORIGINS. */
export function logCorsConfiguration(raw = process.env.CORS_ORIGINS): void {
  const allowed = parseCorsOrigins(raw);
  logger.log(
    allowed.length === 0
      ? 'CORS_ORIGINS vide : toutes les origines sont acceptées.'
      : `Origines autorisées : ${allowed.join(', ')}`,
  );
}
