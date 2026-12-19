# ---------- Étape 1 : build ----------
FROM node:22-bookworm-slim AS build
WORKDIR /app

# openssl : requis par les moteurs Prisma
RUN apt-get update && apt-get install -y --no-install-recommends openssl \
    && rm -rf /var/lib/apt/lists/*

COPY package.json package-lock.json ./
RUN npm ci

COPY . .
# "prebuild" lance prisma generate -> generated/prisma (moteur Linux), puis nest build -> dist/
RUN npm run build


# ---------- Étape 2 : runtime ----------
FROM node:22-bookworm-slim AS runtime
WORKDIR /app
ENV NODE_ENV=production

RUN apt-get update && apt-get install -y --no-install-recommends openssl \
    && rm -rf /var/lib/apt/lists/*

# Dépendances de prod uniquement
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force

# CLI Prisma (devDependency) installé à part, même version que le lockfile, pour "migrate deploy"
RUN PRISMA_VERSION=$(node -p "require('./package-lock.json').packages['node_modules/prisma'].version") \
    && npm install -g prisma@$PRISMA_VERSION && npm cache clean --force

COPY --from=build /app/dist ./dist
COPY --from=build /app/generated ./generated
COPY prisma ./prisma
COPY scripts ./scripts

# Dossier des journaux (route-audit), accessible à l'utilisateur non-root
RUN mkdir -p /app/logs && chown -R node:node /app/logs
USER node

EXPOSE 3002

HEALTHCHECK --interval=30s --timeout=5s --start-period=40s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3002)+'/').then(()=>process.exit(0)).catch(()=>process.exit(1))"

# RUN_MIGRATIONS=true (défini dans docker-compose.yml) : "prisma migrate deploy" à chaque démarrage,
# puis l'API. Si une migration échoue, l'API ne démarre pas (voir : docker compose logs api).
CMD ["sh", "-c", "if [ \"$RUN_MIGRATIONS\" = \"true\" ]; then prisma migrate deploy; fi && exec node dist/main"]
