# Stage 1: Production dependencies only
FROM node:22-alpine AS deps
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev && npm cache clean --force

# Stage 2: Full build (TypeScript -> dist/)
FROM node:22-alpine AS build
WORKDIR /app
COPY package*.json tsconfig.json tsconfig.build.json ./
RUN npm ci
COPY src ./src
RUN npm run build

# Stage 3: Minimal hardened production runtime
FROM node:22-alpine AS runtime
ENV NODE_ENV=production
WORKDIR /app

RUN addgroup -g 1001 -S nodejs && adduser -S deskflow -u 1001 -G nodejs

COPY --from=deps --chown=deskflow:nodejs /app/node_modules ./node_modules
COPY --from=build --chown=deskflow:nodejs /app/dist ./dist
COPY --chown=deskflow:nodejs package.json ./package.json
COPY --chown=deskflow:nodejs database ./database

USER deskflow
EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD ["node", "-e", "const p = process.env.PORT || 3000; fetch(`http://127.0.0.1:${p}/health`).then((r) => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"]

CMD ["sh", "-c", "node dist/db/migrate.js && ([ \"$AUTO_SEED\" = \"true\" ] && node dist/db/seed.js || true) && node dist/server.js"]
