# Backend image: Express 5 + Prisma 7 (driver adapter) + PostgreSQL.
# Build context must be the repository root (Railway default).

# syntax=docker/dockerfile:1

FROM node:22-bookworm-slim AS build
WORKDIR /app

# Copy only the workspace manifests first so dependency layers cache well.
COPY package.json package-lock.json ./
COPY backend/package.json ./backend/package.json
COPY frontend/package.json ./frontend/package.json

RUN npm ci --workspace backend --include-workspace-root

COPY backend ./backend

# `prisma generate` loads prisma.config.ts, which reads DATABASE_URL.
# Generation does not connect to a database, so a placeholder is fine here;
# the real value is injected by Railway at runtime.
ENV DATABASE_URL="postgresql://build:build@127.0.0.1:5432/build"
RUN npm run build --workspace backend

FROM node:22-bookworm-slim AS runtime
ENV NODE_ENV=production
WORKDIR /app

# The Prisma CLI is kept in the image so `prisma migrate deploy` can run on start.
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/package.json ./package.json
COPY --from=build /app/backend/package.json ./backend/package.json
COPY --from=build /app/backend/dist ./backend/dist
COPY --from=build /app/backend/prisma ./backend/prisma
COPY --from=build /app/backend/prisma.config.ts ./backend/prisma.config.ts

WORKDIR /app/backend
EXPOSE 4000

# Apply committed migrations, then start the API. Safe to run on every deploy.
CMD ["sh", "-c", "npx prisma migrate deploy && node dist/server.js"]
