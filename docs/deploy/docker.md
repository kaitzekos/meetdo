# Run meetdo with Docker

meetdo ships as one container image: `ghcr.io/kaitzekos/meetdo`. It holds the server and the web app. All state lives in one SQLite database under `/data`.

Images are built for `linux/amd64` and `linux/arm64`. Tags:

- `latest`: the newest release
- `1`, `1.2`, `1.2.3`: a major line, a minor line, or one exact release

## Quick start with Docker Compose

You need Docker with the Compose plugin (version 2.24 or newer).

```sh
git clone https://github.com/kaitzekos/meetdo.git
cd meetdo
cp .env.example .env     # edit if you want; every value is optional
docker compose up -d
```

Open http://localhost:3000.

`docker compose up` pulls the published image. To build from your checkout instead, run `docker compose up -d --build`.

To use a different host port, set `MEETDO_PORT` in `.env`. Leave `PORT` unset when you use Compose: the container always listens on 3000.

## Plain docker run

```sh
docker volume create meetdo-data
docker run -d --name meetdo --restart unless-stopped \
  -p 3000:3000 \
  -v meetdo-data:/data \
  --env-file .env \
  ghcr.io/kaitzekos/meetdo:latest
```

## Configuration

Every setting is an environment variable. [`.env.example`](../../.env.example) lists them all with their defaults. The ones that matter most on a server:

- `PUBLIC_URL`: the address people use, such as `https://meetdo.example.org`. Used for the links and webhook URLs that meetdo shows to hosts.
- `TRUST_PROXY`: set it when a reverse proxy or tunnel sits in front of meetdo. See [cloudflare-tunnel.md](cloudflare-tunnel.md#trust_proxy) for the values.
- `CREATE_PASSWORD`: set it if the site is public and you do not want strangers to create events.
- `APP_SECRET`: encrypts connector secrets in the database. If you leave it unset, meetdo creates one and saves it as `/data/app-secret`. Either way, keep it: if it changes, saved connector secrets can no longer be read and you have to enter them again.

## What is in /data

- `meetdo.db`, plus `meetdo.db-wal` and `meetdo.db-shm` while it runs: the database
- `app-secret`: the generated secret, only when `APP_SECRET` is not set

The image runs the server as the unprivileged `node` user. On start it makes sure `/data` belongs to that user, so bind mounts and hosted volumes work without extra steps.

## Health check

`GET /api/health` returns `{"ok":true,...}`. The image has a built-in Docker `HEALTHCHECK` that calls it every 30 seconds. `docker compose ps` shows the result.

## Backups

Back up the whole `/data` folder. It holds every event and, if you did not set `APP_SECRET`, the secret that decrypts saved connector secrets.

### Offline backup (simplest)

Stop the server so the database files are consistent, archive the volume, then start it again:

```sh
docker compose stop meetdo
docker compose run --rm --no-deps -v "$PWD":/backup --entrypoint tar meetdo \
  czf /backup/meetdo-data-$(date +%F).tar.gz -C /data .
docker compose start meetdo
```

### Online backup

This uses SQLite's backup API, so the server can keep running:

```sh
docker compose exec -u node meetdo node -e \
  "new (require('better-sqlite3'))('/data/meetdo.db').backup('/data/meetdo-backup.db').then(() => console.log('done'))"
docker compose cp meetdo:/data/meetdo-backup.db ./meetdo-backup-$(date +%F).db
docker compose exec meetdo rm /data/meetdo-backup.db
```

Also copy `/data/app-secret` once if you rely on the generated secret:

```sh
docker compose cp meetdo:/data/app-secret ./app-secret
```

### Restore

```sh
docker compose stop meetdo
docker compose run --rm --no-deps -v "$PWD":/backup --entrypoint sh meetdo \
  -c 'rm -rf /data/* && tar xzf /backup/meetdo-data-YYYY-MM-DD.tar.gz -C /data'
docker compose start meetdo
```

To restore from an online backup file, put it back as `/data/meetdo.db` with the server stopped, and delete any old `meetdo.db-wal` and `meetdo.db-shm` files next to it.

## Upgrades

1. Read the release notes.
2. Take a backup.
3. Pull and restart:

   ```sh
   docker compose pull
   docker compose up -d
   ```

   If you build from source: `git pull && docker compose up -d --build`.

The server applies database migrations on start. There is no manual migration step. Going back to an older version after a migration is not supported, so restore your backup if you need to roll back.

To stay on one release line, change the `image:` line in `docker-compose.yml`, for example to `ghcr.io/kaitzekos/meetdo:1.2`.

## Optional services

`docker-compose.yml` has two services that only start when you ask for their profile:

- `tunnel`: runs `cloudflared` to give the server a public HTTPS address. See [cloudflare-tunnel.md](cloudflare-tunnel.md).
- `zoom-bot`: a bot that joins a Zoom meeting as a panelist and forwards the chat to an event. Set the `ZOOM_*`, `EVENT_ID` and `INGEST_TOKEN` values in `.env`, then run `docker compose --profile zoom-bot up -d`. See [the Zoom connector guide](../connectors/zoom.md).

You can combine profiles: `docker compose --profile tunnel --profile zoom-bot up -d`.
