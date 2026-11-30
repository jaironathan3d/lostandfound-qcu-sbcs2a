# Frontend image: Vite build served by nginx with SPA fallback.
# Build context must be the repository root (Railway default).

# syntax=docker/dockerfile:1

FROM node:22-bookworm-slim AS build
WORKDIR /app

COPY package.json package-lock.json ./
COPY backend/package.json ./backend/package.json
COPY frontend/package.json ./frontend/package.json

RUN npm ci --workspace frontend --include-workspace-root

COPY frontend ./frontend

# Vite bakes this into the bundle at build time. Declaring it as an ARG is
# required for Railway to pass the service variable into the Docker build.
ARG VITE_BACKEND_URL
ENV VITE_BACKEND_URL=$VITE_BACKEND_URL
RUN test -n "$VITE_BACKEND_URL" || (echo "VITE_BACKEND_URL build arg is required" && exit 1)
RUN npm run build --workspace frontend

FROM nginx:alpine AS runtime

COPY deploy/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/frontend/dist /usr/share/nginx/html

EXPOSE 8080
