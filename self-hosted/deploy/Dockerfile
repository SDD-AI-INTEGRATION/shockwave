FROM node:26.13.1-bookworm-slim AS sites
WORKDIR /sites
COPY --from=sites_ui /package.json /package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY --from=sites_ui /apps ./apps
COPY --from=sites_ui /packages ./packages
COPY --from=sites_ui /scripts ./scripts
COPY --from=sites_ui /vite.config.ts ./
RUN npm run build:self-hosted && test -s dist-self-hosted/fase-1/operations.html && test ! -e dist-self-hosted/review-api.js

FROM node:26.13.1-alpine@sha256:6bd9ab43c0ec0190ca7b2d193906cb8b7edf6e7f4afa43ddeccd6452710bffb5 AS build
WORKDIR /app
COPY package.json package-lock.json ./
COPY backend/package.json backend/package.json
COPY frontend/package.json frontend/package.json
RUN npm ci --no-audit --no-fund
COPY backend backend
COPY frontend frontend
COPY database database
COPY --from=sites /sites/dist-self-hosted/ frontend/public/
ENV API_ORIGIN=http://backend:4000 NEXT_TELEMETRY_DISABLED=1 SHOCKWAVE_SITES_UI=1
RUN npm run build && npm prune --omit=dev --no-audit --no-fund
FROM node:26.13.1-alpine@sha256:6bd9ab43c0ec0190ca7b2d193906cb8b7edf6e7f4afa43ddeccd6452710bffb5 AS runtime
# Use the previously tested Alpine runtime and its current security updates.
# npm is needed only during build; do not ship its vulnerable private tar package.
RUN apk upgrade --no-cache \
    && rm -rf /usr/local/lib/node_modules/npm /usr/local/bin/npm /usr/local/bin/npx \
    && test ! -e /usr/local/lib/node_modules/npm/node_modules/tar/package.json \
    && ! command -v npm
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 SHOCKWAVE_SITES_UI=1
COPY --from=build --chown=node:node /app /app
RUN mkdir -p /app/storage/documents && chown -R node:node /app/storage
USER node
EXPOSE 3000 4000
CMD ["node","node_modules/next/dist/bin/next","start","frontend"]
