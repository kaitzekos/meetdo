# Deploy meetdo on Fly.io

meetdo runs on Fly.io as one Machine with one volume mounted at `/data`. You get an HTTPS address like `https://your-app.fly.dev`, which works for webhooks.

Run exactly one Machine. The database is a SQLite file on the volume, and live updates are held in memory, so a second Machine would have its own separate data.

## 1. Create the app and the volume

Install `flyctl` and log in, then pick an app name and a region close to your audience:

```sh
fly apps create your-meetdo
fly volumes create meetdo_data --app your-meetdo --region ams --size 1
```

1 GB is plenty for most use. You can extend it later with `fly volumes extend`.

## 2. Write fly.toml

Create `fly.toml` in an empty folder (or in your checkout):

```toml
app = "your-meetdo"
primary_region = "ams"

[build]
  image = "ghcr.io/kaitzekos/meetdo:latest"

[env]
  PUBLIC_URL = "https://your-meetdo.fly.dev"
  TRUST_PROXY = "1"

[[mounts]]
  source = "meetdo_data"
  destination = "/data"

[http_service]
  internal_port = 3000
  force_https = true
  # Keep the Machine running: stopping it would drop live audience connections.
  auto_stop_machines = "off"
  auto_start_machines = true
  min_machines_running = 1

  [[http_service.checks]]
    method = "GET"
    path = "/api/health"
    interval = "30s"
    timeout = "5s"
    grace_period = "20s"
```

To deploy from your checkout instead of the published image, remove the `[build]` section. `fly deploy` then builds the `Dockerfile` in the current folder.

`TRUST_PROXY = "1"` is right here because Fly's proxy is the one hop in front of the app. See [cloudflare-tunnel.md](cloudflare-tunnel.md#trust_proxy) for what the values mean.

## 3. Set secrets

Secrets are set with `fly secrets`, not in `fly.toml`:

```sh
fly secrets set --app your-meetdo APP_SECRET="$(openssl rand -base64 32)"
fly secrets set --app your-meetdo CREATE_PASSWORD="choose-one"          # optional
fly secrets set --app your-meetdo ANTHROPIC_API_KEY="sk-ant-..."        # optional
```

Write `APP_SECRET` down somewhere safe. If it changes, saved connector secrets can no longer be read. If you skip it, meetdo creates one on the volume at `/data/app-secret`.

All settings are listed in [`.env.example`](../../.env.example).

## 4. Deploy

```sh
fly deploy --ha=false
```

`--ha=false` makes sure Fly creates one Machine, not two. Check with `fly status`. If you see more than one Machine, run `fly scale count 1`.

Open `https://your-meetdo.fly.dev`.

## Custom domain

```sh
fly certs add meetdo.example.org --app your-meetdo
```

Follow the DNS instructions it prints, then change `PUBLIC_URL` in `fly.toml` and run `fly deploy` again.

## Backups

Fly takes daily snapshots of volumes and keeps them for 5 days by default (`fly volumes snapshots list meetdo_data`). For your own copy, take an online backup and download it:

```sh
fly ssh console --app your-meetdo -C "node -e \"new (require('/app/node_modules/better-sqlite3'))('/data/meetdo.db').backup('/data/meetdo-backup.db').then(() => console.log('done'))\""
fly ssh sftp get /data/meetdo-backup.db ./meetdo-backup.db --app your-meetdo
fly ssh console --app your-meetdo -C "rm /data/meetdo-backup.db"
```

## Upgrades

Take a backup, then run `fly deploy` again. With `image = "ghcr.io/kaitzekos/meetdo:latest"` it pulls the newest release. Pin a release line with a tag such as `ghcr.io/kaitzekos/meetdo:1.2`. Database migrations run on start.
