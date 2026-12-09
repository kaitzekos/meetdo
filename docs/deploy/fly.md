# Deploy meetdo on Fly.io

meetdo runs on Fly.io as one Machine with one volume mounted at `/data`. You get an HTTPS address like `https://your-app.fly.dev`, which works for webhooks.

Run exactly one Machine. The database is a SQLite file on the volume, and live updates are held in memory, so a second Machine would have its own separate data.

## 1. Create the app and the volume

Install `flyctl` and log in, then pick an app name and a region close to your audience:

```sh
fly apps create your-meetdo
fly volumes create meetdo_data --app your-meetdo --region ams --size 1
```

If you want the [meeting bot](../connectors/meeting-bot.md), also create an empty app for it. meetdo starts one Machine there per bot, and each Machine destroys itself when its bot leaves:

```sh
fly apps create your-meetdo-bots
```

1 GB is plenty for most use. You can extend it later with `fly volumes extend`.

## 2. Write fly.toml

The repository has a ready [`fly.toml`](../../fly.toml). Copy it into an empty folder (or use it in your checkout) and change `your-meetdo` and `your-meetdo-bots` to your app names. It sets:

- `PUBLIC_URL` to the app's `fly.dev` address, which webhooks need.
- `TRUST_PROXY = "1"`.
- `BOT_RUNNER = "fly"`, `BOT_FLY_APP` and `MAX_BOTS = "2"` for the meeting bot. Remove these three lines if you don't use it.
- The `meetdo_data` volume at `/data`, one always-on `shared-cpu-1x` Machine with 512 MB, and a health check on `/api/health`.

To deploy from your checkout instead of the published image, remove the `[build]` section. `fly deploy` then builds the `Dockerfile` in the current folder.

`TRUST_PROXY = "1"` is right here because Fly's proxy is the one hop in front of the app. See [cloudflare-tunnel.md](cloudflare-tunnel.md#trust_proxy) for what the values mean.

## 3. Set secrets

Secrets are set with `fly secrets`, not in `fly.toml`:

```sh
fly secrets set --app your-meetdo APP_SECRET="$(openssl rand -base64 32)"
fly secrets set --app your-meetdo CREATE_PASSWORD="choose-one"          # recommended: without it anyone can create events
fly secrets set --app your-meetdo ANTHROPIC_API_KEY="sk-ant-..."        # optional
```

For the meeting bot, give meetdo a token that can manage only the bot app. `fly tokens create deploy` prints it starting with `FlyV1 `; copy the whole string, including that prefix:

```sh
fly secrets set --app your-meetdo FLY_API_TOKEN="$(fly tokens create deploy --app your-meetdo-bots --expiry 8760h)"
fly secrets set --app your-meetdo ZOOM_SDK_KEY="..." ZOOM_SDK_SECRET="..."  # optional, for Zoom meetings
```

Write `APP_SECRET` down somewhere safe. If it changes, saved connector secrets can no longer be read. If you skip it, meetdo creates one on the volume at `/data/app-secret`.

All settings are listed in [`.env.example`](../../.env.example).

## 4. Deploy

```sh
fly deploy --ha=false
```

`--ha=false` makes sure Fly creates one Machine, not two. Check with `fly status`. If you see more than one Machine, run `fly scale count 1`.

Open `https://your-meetdo.fly.dev`.

## Meeting bots on Fly.io

With `BOT_RUNNER=fly`, sending a bot creates a Machine in the bot app from `ghcr.io/kaitzekos/meetdo-bot` (set `BOT_IMAGE` to use another image). The Machine runs that one bot and is destroyed when it leaves: when the meeting ends, someone removes it, you press **Make the bot leave**, or after 6 hours. Nothing keeps running between meetings.

Each bot Machine is a `shared-cpu-2x` with 2 GB of memory (`BOT_MEMORY_MB` changes it), billed by the second while it is in a meeting. `MAX_BOTS` caps how many run at once. To see bots that are running, use `fly machines list --app your-meetdo-bots`.

Test connection on a Meeting bot source checks the token and the app. Fly's own usage and costs are under **Billing** in the Fly.io dashboard.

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
