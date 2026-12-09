# syntax=docker/dockerfile:1
# meetdo server + web app in one image. Build: docker build -t meetdo .
ARG NODE_IMAGE=node:26-bookworm-slim

# Collect only the package manifests so dependency layers stay cached when source changes.
FROM --platform=$BUILDPLATFORM ${NODE_IMAGE} AS manifests
WORKDIR /src
COPY . .
RUN mkdir /out \
  && cp package.json package-lock.json /out/ \
  && find apps packages -mindepth 2 -maxdepth 2 -name package.json -exec cp --parents {} /out/ \;

# Build the web app and the server bundle. The output is plain JS, so this runs on the build host's platform.
FROM --platform=$BUILDPLATFORM ${NODE_IMAGE} AS build
WORKDIR /app
COPY --from=manifests /out/ ./
# Scripts are skipped: the build does not load better-sqlite3, and esbuild works without its postinstall.
RUN npm ci --ignore-scripts -w @meetdo/shared -w @meetdo/web -w @meetdo/server
COPY . .
RUN npm run build

# Production dependencies of the server for the target platform.
# better-sqlite3 ships prebuilt binaries, so its implicit node-gyp build is skipped; the check below fails the build if none fits.
FROM ${NODE_IMAGE} AS deps
WORKDIR /app
COPY --from=manifests /out/ ./
RUN npm ci --omit=dev --ignore-scripts -w @meetdo/server \
  && node -e "new (require('better-sqlite3'))(':memory:').close()"

FROM ${NODE_IMAGE}
ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=3000 \
    DATA_DIR=/data \
    WEB_DIST=/app/apps/web/dist
WORKDIR /app
COPY --from=deps /app/package.json ./package.json
COPY --from=deps /app/node_modules ./node_modules
COPY --from=build /app/apps/server/package.json ./apps/server/package.json
# dist/ includes dist/drizzle, the migrations the server applies on start.
COPY --from=build /app/apps/server/dist ./apps/server/dist
COPY --from=build /app/apps/web/dist ./apps/web/dist
COPY --chmod=755 docker-entrypoint.sh /usr/local/bin/docker-entrypoint.sh
# Cloudflare's tunnel program, for the dashboard's "Share publicly" button. A static binary from the official image.
COPY --from=cloudflare/cloudflared:2026.12.0 /usr/local/bin/cloudflared /usr/local/bin/cloudflared
RUN mkdir -p /data && chown node:node /data
VOLUME /data
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/api/health').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"]
# The entrypoint starts as root only to fix volume ownership, then runs the server as the unprivileged node user.
ENTRYPOINT ["docker-entrypoint.sh"]
CMD ["node", "apps/server/dist/index.js"]
