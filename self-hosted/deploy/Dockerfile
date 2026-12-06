FROM node:26.13.1-trixie-slim@sha256:abe7e5a82b61a8ef67b315b85497c9e65173387ccf2f4a029248184b8e020be5 AS sites
WORKDIR /sites
COPY --from=sites_ui /package.json /package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY --from=sites_ui /apps ./apps
COPY --from=sites_ui /packages ./packages
COPY --from=sites_ui /scripts ./scripts
COPY --from=sites_ui /vite.config.ts ./
RUN npm run build:self-hosted && test -s dist-self-hosted/fase-1/operations.html && test ! -e dist-self-hosted/review-api.js

FROM node:26.13.1-trixie-slim@sha256:abe7e5a82b61a8ef67b315b85497c9e65173387ccf2f4a029248184b8e020be5 AS build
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
FROM node:26.13.1-trixie-slim@sha256:abe7e5a82b61a8ef67b315b85497c9e65173387ccf2f4a029248184b8e020be5 AS runtime
# The running services use Node directly. npm and its private dependencies are build tools.
RUN apt-get update && apt-get upgrade -y && rm -rf /var/lib/apt/lists/* \
    && rm -rf /usr/local/lib/node_modules/npm /usr/local/bin/npm /usr/local/bin/npx
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 SHOCKWAVE_SITES_UI=1
COPY --from=build --chown=node:node /app /app
RUN mkdir -p /app/storage/documents && chown -R node:node /app/storage
USER node
EXPOSE 3000 4000
CMD ["node","node_modules/next/dist/bin/next","start","frontend"]
