# meetdo Zoom panelist bot. Build from this folder: docker build -t meetdo-zoom-bot apps/zoom-bot
# The base image ships Chromium and its OS dependencies; its tag must match the playwright version in package.json.
FROM mcr.microsoft.com/playwright:v1.65.2-noble

WORKDIR /app
ENV NODE_ENV=production
COPY package.json ./
RUN npm install --omit=dev --no-package-lock --no-audit --no-fund
# Node runs the TypeScript sources directly (type stripping, Node >= 22.18).
COPY src ./src

USER pwuser
CMD ["node", "src/index.ts"]
