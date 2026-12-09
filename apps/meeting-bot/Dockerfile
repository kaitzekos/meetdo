# meetdo meeting bot worker. Build from the repo root, so the extension's chat readers can be copied in:
#   docker build -f apps/meeting-bot/Dockerfile -t meetdo-bot .
# The base image ships Chromium, its OS dependencies and Xvfb; its tag must match the playwright version in package.json.
FROM mcr.microsoft.com/playwright:v1.65.2-noble

WORKDIR /app
# Google Meet refuses headless browsers, so Chromium runs headed on a virtual screen (Xvfb).
ENV NODE_ENV=production \
    EXTENSION_DIR=/app/extension \
    BOT_HEADLESS=false
COPY apps/meeting-bot/package.json ./
RUN npm install --omit=dev --no-package-lock --no-audit --no-fund
# Node runs the TypeScript sources directly (type stripping, Node >= 22.18).
COPY apps/meeting-bot/src ./src
COPY apps/extension/src ./extension/src
COPY apps/extension/platforms ./extension/platforms

USER pwuser
EXPOSE 3100
# Xvfb runs in the background and Node replaces the shell, so stop signals (docker stop, Fly) reach the bot and it leaves the meeting cleanly.
ENV DISPLAY=:99
CMD ["sh", "-c", "Xvfb :99 -screen 0 1280x800x24 -nolisten tcp >/dev/null 2>&1 & exec node src/index.ts"]
