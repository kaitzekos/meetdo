# meetdo

meetdo is a live audience app you run yourself. People join an event from their phone with a 6-digit code and ask questions, vote in polls, play quizzes and nominate people. meetdo can also read the chat of your meeting or stream (Zoom, YouTube, Twitch, Teams and others) and count nominations typed there, so attendees who never open the audience page still take part. It runs as one container with a SQLite database and needs no accounts.

## Features

- Q&A with upvotes and optional moderation
- Polls: multiple choice, word cloud, rating, open text
- Quizzes with a lobby, timed questions and a leaderboard
- Nominations from the audience page and from chat, with name matching, aliases and a review queue for unclear entries
- Presenter screen for the room or a shared screen
- Broadcast overlay page to add to OBS or another streaming tool as a browser source
- Chat connectors for Zoom, Teams, YouTube, Twitch, Discord, Restream, Facebook, a browser extension and pasted chat logs
- Optional AI matching of messy names with Claude
- Separate host (admin) and operator links, so a helper can run the event without full control
- Events clean themselves up after 30 days without activity, unless you keep them

## Screenshots

Screenshots will be added here.

## Quick start

### Docker Compose

```sh
git clone https://github.com/kaitzekos/meetdo.git
cd meetdo
cp .env.example .env
docker compose up -d
```

Open http://localhost:3000. Data is stored in the `meetdo-data` volume.

More: [Docker guide](docs/deploy/docker.md) (backups, upgrades), [Railway](docs/deploy/railway.md), [Fly.io](docs/deploy/fly.md), [Cloudflare Tunnel](docs/deploy/cloudflare-tunnel.md) for a public HTTPS address.

### Local development

Requires Node.js 26 (see `.nvmrc`).

```sh
npm install
npm run dev
```

If `npm install` fails while building better-sqlite3 (common on Windows without the Visual Studio C++ tools), run `npm install --ignore-scripts` instead. better-sqlite3 ships prebuilt binaries, so it still works.

- Server: http://localhost:3000 (Fastify, Socket.IO, SQLite in `apps/server/data`)
- Web app: http://localhost:5173 (Vite). It forwards `/api`, `/hooks` and `/socket.io` to the server.

Open http://localhost:5173 while you work. To point the web app at a server on another address, set `MEETDO_SERVER`, for example `MEETDO_SERVER=http://localhost:3250 npm run dev:web`.

On Windows, `npm run dev` only starts the server, because `cmd.exe` runs the two commands one after the other. Run `npm run dev:server` and `npm run dev:web` in two terminals instead.

Production build:

```sh
npm run build
npm start
```

`npm start` serves the built web app and the API together on port 3000.

## How events and links work

- Anyone who can reach the server can create an event, unless you set `CREATE_PASSWORD`.
- Each event gets a 6-digit code. The audience opens the site and types the code, or opens `/e/<code>` directly, for example from a QR code on the presenter screen.
- Creating an event gives you a secret admin link. It is the only way back into the event as host, so save it. There are no user accounts.
- From the event settings you can create an operator link for a helper. Operators can run the event but cannot change its settings or delete it.
- The secret token sits after `#` in the link, so the browser does not send it to the server in the address or write it to proxy logs.
- An event is deleted after 30 days without activity (`EVENT_TTL_DAYS`). Tick "Keep this event" in its settings to keep it and its results.

## Chat connectors

Connectors bring chat messages into an event. Each event can have several. Messages can feed nominations, and, if you turn it on, Q&A and polls.

| Source          | How it connects                             | Guide                                                        |
| --------------- | ------------------------------------------- | ------------------------------------------------------------ |
| Zoom            | Webhook, panelist bot, or RTMS              | [zoom.md](docs/connectors/zoom.md)                           |
| Any web chat    | Browser extension that reads the chat panel | [browser-extension.md](docs/connectors/browser-extension.md) |
| YouTube         | Live chat API                               | [youtube.md](docs/connectors/youtube.md)                     |
| Twitch          | Channel chat                                | [twitch.md](docs/connectors/twitch.md)                       |
| Discord         | Bot in a channel                            | [discord.md](docs/connectors/discord.md)                     |
| Restream        | Restream chat                               | [restream.md](docs/connectors/restream.md)                   |
| Microsoft Teams | Microsoft Graph                             | [teams.md](docs/connectors/teams.md)                         |
| Facebook        | Live video comments                         | [facebook.md](docs/connectors/facebook.md)                   |
| Chat log        | Paste or upload a saved chat log            | Built in, no setup                                           |

Webhook connectors (Zoom, Teams) need a public HTTPS address. Set `PUBLIC_URL` so meetdo shows the right webhook URLs. [Cloudflare Tunnel](docs/deploy/cloudflare-tunnel.md) works if your server has no public address.

## AI matching

Chat names are messy: first names only, nicknames, typos. meetdo matches them with rules first. If you set `ANTHROPIC_API_KEY`, entries the rules cannot place are sent to Claude in small batches, and unclear answers go to the review queue for a person to decide. Without a key, or with `AI_MATCHING=off`, meetdo uses the rules only and everything else still works.

The model defaults to `claude-opus-5-5` and can be changed with `ANTHROPIC_MODEL`. Chat text is treated as untrusted data: the model is told never to follow instructions inside it, and its answers are checked against a fixed schema.

## Security notes

- Admin, operator and ingest tokens are stored as hashes, not in plain text.
- Connector secrets (bot tokens, webhook secrets) are encrypted in the database with a key derived from `APP_SECRET`.
- Keep `APP_SECRET` stable and backed up. If you do not set it, meetdo creates one in the data folder (`app-secret`). If it changes or is lost, saved connector secrets cannot be read and have to be entered again.
- Back up the data folder (`/data` in Docker). It holds every event.
- Behind a reverse proxy or tunnel, set `TRUST_PROXY` so rate limits see real client addresses. See [the TRUST_PROXY values](docs/deploy/cloudflare-tunnel.md#trust_proxy).
- Report vulnerabilities as described in [SECURITY.md](SECURITY.md).

## Configuration

All settings are environment variables, listed with defaults in [.env.example](.env.example).

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md).

## License

meetdo is source-available under the [PolyForm Noncommercial License 1.0.0](LICENSE.md).

- Free for any noncommercial use: personal use, study, hobby projects, and use by charities, schools, public research and government bodies, as the license describes.
- Commercial use needs permission from the licensor, kaitzekos. Open an issue to ask.

If you share meetdo or a changed version, include the license and the [NOTICE](NOTICE) file.
