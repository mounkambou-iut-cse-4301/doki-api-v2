// src/observability/route-audit.ts
// Journal d'observation (phase 0) : n'influence JAMAIS la réponse.
// But : savoir, route par route, si les applis mobiles (patient/médecin) envoient
// déjà un token valide et des identifiants cohérents avec ce token, avant de
// fermer une route. Aucun body, aucun token, aucun identifiant n'est écrit.
import { appendFile, mkdir } from 'fs/promises';
import { join } from 'path';
import type { NextFunction, Request, Response } from 'express';
import { JwtService } from '@nestjs/jwt';

export type AuthState = 'none' | 'invalid' | 'valid' | 'unverifiable';
export type IdCheck = 'match' | 'mismatch' | 'n/a';

export interface RouteAuditEntry {
  ts: string;
  method: string;
  route: string;
  status: number;
  auth: AuthState;
  userType: string | null;
  client: 'browser' | 'other';
  ua: string;
  idCheck: IdCheck;
}

// Champs qui, s'ils sont présents, devraient désigner l'utilisateur du token.
const OWNER_PARAM_KEYS = ['userId', 'patientId', 'medecinId', 'senderId'];
const OWNER_BODY_KEYS = [
  'userId',
  'patientId',
  'medecinId',
  'senderId',
  'expediteurId',
];

const jwt = new JwtService();

export function readAuth(
  authorization: string | undefined,
  secret: string | undefined,
): { auth: AuthState; sub: number | null; userType: string | null } {
  const [scheme, token] = (authorization ?? '').split(' ');
  if (scheme !== 'Bearer' || !token)
    return { auth: 'none', sub: null, userType: null };
  if (!secret) return { auth: 'unverifiable', sub: null, userType: null };
  try {
    const payload = jwt.verify<{ sub?: number; userType?: string }>(token, {
      secret,
    });
    return {
      auth: 'valid',
      sub:
        typeof payload.sub === 'number'
          ? payload.sub
          : Number(payload.sub ?? NaN),
      userType: payload.userType ?? null,
    };
  } catch {
    return { auth: 'invalid', sub: null, userType: null };
  }
}

export function checkOwnerIds(
  sub: number | null,
  params: Record<string, unknown> | undefined,
  body: unknown,
): IdCheck {
  if (sub === null || Number.isNaN(sub)) return 'n/a';
  const values: unknown[] = [];
  for (const k of OWNER_PARAM_KEYS)
    if (params?.[k] !== undefined) values.push(params[k]);
  if (body && typeof body === 'object' && !Array.isArray(body)) {
    const b = body as Record<string, unknown>;
    for (const k of OWNER_BODY_KEYS) if (b[k] !== undefined) values.push(b[k]);
  }
  if (values.length === 0) return 'n/a';
  return values.every((v) => String(v) === String(sub)) ? 'match' : 'mismatch';
}

export function buildAuditEntry(
  req: Request,
  res: Response,
  now = new Date(),
): RouteAuditEntry {
  const routePath = (req.route as { path?: string } | undefined)?.path;
  const { auth, sub, userType } = readAuth(
    req.headers.authorization,
    process.env.JWT_SECRET,
  );
  return {
    ts: now.toISOString(),
    method: req.method,
    route: routePath ? `${req.baseUrl}${routePath}` : 'UNMATCHED',
    status: res.statusCode,
    auth,
    userType,
    client: req.headers.origin ? 'browser' : 'other',
    ua: String(req.headers['user-agent'] ?? '').slice(0, 80),
    idCheck: checkOwnerIds(sub, req.params, req.body),
  };
}

/**
 * Actif uniquement si ROUTE_AUDIT_ENABLED=true.
 * Dossier : ROUTE_AUDIT_DIR, sinon logs/route-audit (ignoré par git).
 */
export function routeAuditMiddleware() {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (
      process.env.ROUTE_AUDIT_ENABLED !== 'true' ||
      req.method === 'OPTIONS'
    ) {
      next();
      return;
    }
    const dir =
      process.env.ROUTE_AUDIT_DIR || join(process.cwd(), 'logs', 'route-audit');
    res.on('finish', () => {
      try {
        const entry = buildAuditEntry(req, res);
        const file = join(dir, `${entry.ts.slice(0, 10)}.jsonl`);
        void mkdir(dir, { recursive: true })
          .then(() => appendFile(file, JSON.stringify(entry) + '\n'))
          .catch(() => undefined);
      } catch {
        // l'observation ne doit jamais casser une requête
      }
    });
    next();
  };
}
