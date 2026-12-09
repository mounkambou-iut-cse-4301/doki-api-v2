# doki-api-v2

## Contexte
- TypeScript, NestJS 11, API HTTP REST documentée avec @nestjs/swagger.
- Données : Prisma 6 sur MySQL ; client généré dans generated/prisma ; migrations dans prisma/migrations/.
- Tests : Jest + Supertest (doc des tests : test/README.md).

## Règles critiques
- IMPORTANT : .env (et .env.local, .env.production…) appartient uniquement à moi. Ne le lis pas, ne l'ouvre pas,
  n'affiche pas son contenu, ne le modifie pas, ne l'ajoute pas à git, ne le commit pas, ne le push pas, et
  n'utilise pas ses valeurs pour lancer une commande. Une nouvelle variable s'ajoute sans valeur dans
  .env.example, et tu me dis laquelle remplir. Les tests utilisent des valeurs factices.
- IMPORTANT : ne modifie ni ne supprime jamais un dossier existant de prisma/migrations/. Modifie
  prisma/schema.prisma, puis écris le SQL hors ligne dans un nouveau dossier prisma/migrations/<horodatage>_<nom>/
  avec `npx prisma migrate diff --from-schema-datamodel <ancien schéma> --to-schema-datamodel prisma/schema.prisma
  --script`. Ne lance ni `migrate dev`, ni `migrate deploy`, ni `db push` (ils utilisent la base de .env) : je les lance.
- IMPORTANT : les applis patient et médecin sont en production et ne peuvent pas être mises à jour. Ne change ni
  le chemin, ni le body attendu, ni le format de réponse d'une route qu'elles appellent ; ne ferme une route
  qu'elles appellent que si `node scripts/route-audit-report.js` montre que tous leurs appels ont un token valide.
  Les fronts admin (adminDokita-v2) et hôpital (hopitalDokita-v2) peuvent, eux, être modifiés.

## Commandes
- `npm run start:dev` : serveur en watch (port PORT, sinon 3007).
- `npm test` : tests unitaires (lance `prisma generate` avant).
- `npm run test:e2e` : tests e2e (Prisma simulé, aucune base nécessaire).
- `npm run lint` : ESLint avec --fix, il modifie les fichiers.
- `npm run build` : `prisma generate` puis `nest build`.

## Définition de « terminé »
- `npm run lint`, `npm run build`, `npm test` et `npm run test:e2e` passent.
- Toute route ajoutée ou modifiée a sa doc Swagger et ses tests, pour chaque statut (section suivante).
- Tout changement de prisma/schema.prisma est livré avec son dossier de migration.

## API / Swagger
- Une route réservée à des types d'utilisateur utilise `@AdminOnly()` ou `@RequireUserTypes(...)`
  (src/auth/decorators/roles.decorator.ts), jamais un contrôle de userType écrit à la main dans le contrôleur.
- La doc d'une route vit dans src/<module>/decorators/api-<module>.decorator.ts (applyDecorators avec
  ApiOperation, ApiBody, ApiResponse) ; le contrôleur appelle ce décorateur. Si le dossier n'existe pas, crée-le.
- Chaque route documente TOUS les statuts qu'elle peut renvoyer (200 ou 201, 400, 401, 403, 404, 409, 500, 503
  selon la route), chacun avec un exemple de réponse recopié des tests, plus un exemple de body d'entrée.
- Les tests couvrent chacun de ces statuts (*.controller.spec.ts / *.service.spec.ts et test/app.e2e-spec.ts).
- /api-docs est protégé par HTTP Basic avec SWAGGER_USERNAME et SWAGGER_PASSWORD lus dans l'environnement ;
  si l'une manque, la doc répond 503. Un test dans test/app.e2e-spec.ts vérifie 401 (sans identifiants ou
  mauvais), 200 (bons), 503 (variable manquante).
- test/app.e2e-spec.ts construit l'app depuis AppModule, pas depuis bootstrap() : toute config globale de
  src/main.ts (ValidationPipe, Swagger, protection) passe par une fonction partagée appelée par main.ts et par le
  test, jamais recopiée à la main.

## Base de données
- SoldeMedecin.solde est chiffré : lis et écris-le uniquement via encryptBalance / decryptBalance /
  addToEncryptedBalance / subtractFromEncryptedBalance de src/utils/secure-balance.ts, jamais un nombre en clair.
- Les tests remplacent PrismaService par un mock (overrideProvider) ; aucun test ne se connecte à une vraie base.

## Erreurs
- Lève les exceptions Nest avec `{ message: '<français>', messageE: '<anglais>' }`, pas une chaîne seule :
  les fronts lisent ces deux champs.
