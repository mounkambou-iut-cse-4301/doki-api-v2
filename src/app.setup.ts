// src/app.setup.ts
// Configuration globale partagée par src/main.ts et test/app.e2e-spec.ts :
// les tests e2e passent ainsi par exactement la même configuration que la prod.
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { timingSafeEqual } from 'crypto';
import type { NextFunction, Request, Response } from 'express';
import type { NestExpressApplication } from '@nestjs/platform-express';
import helmet from 'helmet';
import { routeAuditMiddleware } from './observability/route-audit';

export const SWAGGER_PATH = 'api-docs';

function safeEqual(a: string, b: string): boolean {
  const ba = Buffer.from(a);
  const bb = Buffer.from(b);
  return ba.length === bb.length && timingSafeEqual(ba, bb);
}

/**
 * Protège la doc Swagger par HTTP Basic (SWAGGER_USERNAME / SWAGGER_PASSWORD).
 * Les variables sont lues à chaque requête ; si l'une manque, la doc est fermée (503).
 */
export function swaggerBasicAuth(
  req: Request,
  res: Response,
  next: NextFunction,
): void {
  const username = process.env.SWAGGER_USERNAME;
  const password = process.env.SWAGGER_PASSWORD;

  if (!username || !password) {
    res.status(503).json({
      message: 'Documentation indisponible.',
      messageE: 'Documentation unavailable.',
    });
    return;
  }

  const [scheme, encoded] = (req.headers.authorization ?? '').split(' ');
  if (scheme === 'Basic' && encoded) {
    const decoded = Buffer.from(encoded, 'base64').toString('utf8');
    const sep = decoded.indexOf(':');
    if (sep >= 0) {
      const userOk = safeEqual(decoded.slice(0, sep), username);
      const passOk = safeEqual(decoded.slice(sep + 1), password);
      if (userOk && passOk) {
        next();
        return;
      }
    }
  }

  res.setHeader('WWW-Authenticate', 'Basic realm="api-docs", charset="UTF-8"');
  res.status(401).json({
    message: 'Identifiants requis pour la documentation.',
    messageE: 'Credentials required for the documentation.',
  });
}

/**
 * Origines navigateur autorisées (CORS_ORIGINS, liste séparée par des virgules).
 * - requête sans Origin (applis mobiles, serveur à serveur) : toujours acceptée ;
 * - CORS_ORIGINS absent : comportement historique conservé (toute origine reflétée).
 */
export function isCorsOriginAllowed(
  origin: string | undefined,
  allowList = process.env.CORS_ORIGINS,
): boolean {
  if (!origin) return true;
  const allowed = (allowList ?? '')
    .split(',')
    .map((o) => o.trim().replace(/\/$/, ''))
    .filter(Boolean);
  if (allowed.length === 0) return true;
  return allowed.includes(origin.replace(/\/$/, ''));
}

export function setupApp(app: INestApplication): void {
  // Derrière nginx : l'IP réelle (rate limiting) vient de X-Forwarded-For.
  // Défaut "loopback" : on ne fait confiance qu'à un proxy sur la même machine.
  (app as NestExpressApplication).set(
    'trust proxy',
    process.env.TRUST_PROXY || 'loopback',
  );

  // En-têtes de sécurité. CSP désactivée (API JSON + Swagger UI) ;
  // CORP cross-origin pour ne pas bloquer les fronts qui affichent des ressources de l'API.
  app.use(
    helmet({
      contentSecurityPolicy: false,
      crossOriginResourcePolicy: { policy: 'cross-origin' },
    }),
  );

  app.enableCors({
    origin: (
      origin: string | undefined,
      callback: (err: Error | null, allow?: boolean) => void,
    ) => callback(null, isCorsOriginAllowed(origin)),
    credentials: true,
    methods: ['GET', 'HEAD', 'PUT', 'PATCH', 'POST', 'DELETE', 'OPTIONS'],
    exposedHeaders: ['Content-Disposition'],
    preflightContinue: false,
    optionsSuccessStatus: 204,
  });

  // Journal d'observation des routes (actif si ROUTE_AUDIT_ENABLED=true)
  app.use(routeAuditMiddleware());

  // Validation globale
  app.useGlobalPipes(
    new ValidationPipe({
      transform: true,
      whitelist: true,
      forbidNonWhitelisted: false,
      transformOptions: { enableImplicitConversion: true },
    }),
  );

  // --- Swagger (protégé avant d'être monté : UI, JSON et YAML) ---
  app.use(
    [`/${SWAGGER_PATH}`, `/${SWAGGER_PATH}-json`, `/${SWAGGER_PATH}-yaml`],
    swaggerBasicAuth,
  );

  const config = new DocumentBuilder()
    .setTitle('DOKITA API VERSION 2')
    .setDescription('API de gestion de DOKITA')
    .setVersion('1.0')
    .addBearerAuth(
      {
        type: 'http',
        scheme: 'bearer',
        bearerFormat: 'JWT',
        in: 'header',
        name: 'Authorization',
      },
      'JWT-auth',
    )
    .build();

  const document = SwaggerModule.createDocument(app, config);
  SwaggerModule.setup(SWAGGER_PATH, app, document, {
    swaggerOptions: { persistAuthorization: true },
  });
}
