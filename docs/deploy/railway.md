# Deploy meetdo on Railway

meetdo runs on Railway as one service with a volume mounted at `/data`. Railway gives it an HTTPS address, which works for webhooks.

## 1. Create the service

In a Railway project, add a new service and pick one source:

- Docker Image: `ghcr.io/kaitzekos/meetdo:latest`. Fastest, uses the published release.
- GitHub Repo: your fork or clone of meetdo. Railway finds the `Dockerfile` at the root and builds it.

## 2. Attach a volume

Attach a volume to the service and set the mount path to `/data`. This is where the database lives. Without a volume, every deploy starts with an empty database.

Keep the service at one replica. The database is a SQLite file on the volume, and live updates are held in memory.

The image starts as root only long enough to give `/data` to its unprivileged `node` user, then runs the server as that user. You do not need `RAILWAY_RUN_UID`.

## 3. Set variables

In the service's Variables tab, add:

| Variable            | Value                                                                                      |
| ------------------- | ------------------------------------------------------------------------------------------ |
| `PORT`              | `3000`                                                                                     |
| `APP_SECRET`        | a long random string, for example from `openssl rand -base64 32`                           |
| `TRUST_PROXY`       | `1`                                                                                        |
| `PUBLIC_URL`        | your Railway address, filled in after step 4, such as `https://your-meetdo.up.railway.app` |
| `CREATE_PASSWORD`   | optional: a password for creating events                                                   |
| `ANTHROPIC_API_KEY` | optional: turns on AI matching for nominations                                             |

Setting `PORT` yourself keeps it in step with the port you give Railway in step 4. Railway also uses it for health checks.

`TRUST_PROXY=1` tells meetdo to take the client address from Railway's edge proxy. See [cloudflare-tunnel.md](cloudflare-tunnel.md#trust_proxy) for what the values mean.

Write `APP_SECRET` down somewhere safe. If it changes, saved connector secrets can no longer be read.

All settings are listed in [`.env.example`](../../.env.example).

## 4. Networking and health check

- In Settings, under Networking, generate a public domain and set the target port to `3000`. Then set `PUBLIC_URL` to that address.
- In Settings, under Deploy, set the healthcheck path to `/api/health`. Railway waits for it to return 200 before it switches traffic to a new deploy.

Services with a volume have a short downtime on each deploy, because the old and new containers cannot share the volume. Deploy between events, not during one.

## Backups

Use the volume's backup settings in Railway to take scheduled or manual backups of `/data`. Keep a copy of `APP_SECRET` outside Railway too.

## Upgrades

- Docker Image source: redeploy the service to pull the newest `latest`, or change the image to a release tag such as `ghcr.io/kaitzekos/meetdo:1.2`.
- GitHub Repo source: pull the new release into your repository; Railway rebuilds on push.

Database migrations run on start.
