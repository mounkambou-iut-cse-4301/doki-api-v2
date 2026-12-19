

// src/main.ts
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { setupApp } from './app.setup';
import * as bodyParser from 'body-parser';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);

  // Permet à Nest d'écouter SIGINT/SIGTERM et d'appeler onModuleDestroy()
  app.enableShutdownHooks();


  // trust proxy, helmet, CORS, validation, Swagger protégé (voir src/app.setup.ts)
  setupApp(app);

  // --- Body parser (si tu veux augmenter la limite) ---
  app.use(bodyParser.json({ limit: '50mb' }));
  app.use(bodyParser.urlencoded({ limit: '50mb', extended: true }));

  // Démarrage serveur
  // HOST=127.0.0.1 en prod (Docker en mode host) : seul le Nginx de la machine peut joindre l'API
  // await app.listen(
  //   Number(process.env.PORT) || 3007,
  //   process.env.HOST || '0.0.0.0',
  // );
const port = Number(process.env.PORT ?? 3007);
const host = process.env.HOST ?? '0.0.0.0';
await app.listen(port, host);
}
bootstrap();
