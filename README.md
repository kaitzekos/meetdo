<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/hero-dark.png">
  <img alt="The meetdo presenter screen showing a live nominations leaderboard, next to a phone that has just sent a nomination" src="docs/screenshots/hero.png" width="100%">
</picture>

# meetdo

**Live Q&A, polls, quizzes and nominations for your meetings and streams.<br>Your audience can join on their phones, or just type in the chat they're already in.**

meetdo reads the chat from Zoom, YouTube, Twitch, Teams and more, and turns it into live results on screen.<br>
You run it on your own server. No accounts and no app to install.

![Status: early release](https://img.shields.io/badge/status-early%20release-ff4bab?style=flat-square)
![License: PolyForm Noncommercial](https://img.shields.io/badge/license-PolyForm%20Noncommercial-1b1b29?style=flat-square)
![Docker](https://img.shields.io/badge/docker-ready-0067b8?style=flat-square)
![Node 22+](https://img.shields.io/badge/node-22%2B-ffe500?style=flat-square&labelColor=1b1b29)

[What it does](#what-it-does) · [Screens](#a-tour-of-the-screens) · [Run it](#run-it-yourself) · [Connect your chat](#connect-your-chat) · [For developers](#for-developers) · [FAQ](#questions) · [Changelog](CHANGELOG.md)

</div>

---

## What it does

meetdo makes a live session two-way. People take part from their phone with a 6-digit code, or simply by typing in the chat of your meeting or stream.

| Feature                   | What it does                                                                                                                                                                         |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Nominations**           | Attendees type a name into the chat. meetdo reads every message, ignores the chatter, understands nicknames and typos, counts each person once, and asks you about anything unclear. |
| **Q&A**                   | The audience asks and upvotes questions. You can moderate, reply in writing, mark questions answered, and put the best one on the big screen.                                        |
| **Polls**                 | Multiple choice, word cloud, rating or open text. People can vote on their phone, or by typing **A**, **B** or **C** in the chat.                                                    |
| **Quizzes**               | Host-paced quizzes with a lobby, timed questions, points for speed and a podium at the end.                                                                                          |
| **Big screen and stream** | A presenter screen for the room, and a see-through overlay for OBS or StreamYard.                                                                                                    |
| **Reports**               | An event report, results files, and a full audit of every chat message and what was decided about it.                                                                                |

### Why the chat matters

Imagine an awards night on Zoom. The host says _"type the name of the person you want to nominate in the chat."_ Three hundred messages arrive in a minute: full names, first names, nicknames, typos, "hi everyone!" and "can you hear me?".

Normally someone counts that by hand. meetdo counts it for you:

- **It understands messy names.** "daniel reyes", "Daniel Reyes!!" and "I nominate Daniel Reyes" all count for **Daniel Reyes**. So do "Daniel" and "Daniel R" on their own, if he's the only nominee they fit, and so does "Danny" once you've told meetdo it's his nickname.
- **It counts each person once.** If someone changes their mind, only their latest name counts.
- **It asks when it isn't sure.** If "Maya" could mean Maya Chen or Maya Okafor, it goes to a review list and you pick with one click.
- **It never double-counts.** Reconnects, retries and importing the same chat file twice add nothing.

> [!NOTE]
> meetdo is in **early release** and changing quickly. See [what's ready](#whats-ready).

## How a session works

```mermaid
flowchart LR
    A["People type in<br/>Zoom, YouTube, Teams…<br/>or use their phone"] --> B["meetdo<br/>reads every message"]
    B --> C{"Clear?"}
    C -- "Yes" --> D["Counted"]
    C -- "Not sure" --> E["Host decides<br/>with one click"]
    E --> D
    D --> F["Live results<br/>on screen, stream<br/>and phones"]
```

1. **Create an event.** Give it a name. You get a private host link and a 6-digit code for your audience.
2. **Add what you need.** A nomination round, some poll questions, a quiz, or just open Q&A.
3. **Connect your chat** (optional). Link Zoom, YouTube, Twitch, Teams and others, or let people use the code on their phones.
4. **Go live.** Open rounds and polls when you're ready. Results update within seconds.
5. **Show it and save it.** Put the presenter screen on the projector, add the overlay to your stream, then download the results.

## A tour of the screens

<sub>All screenshots show sample data from a made-up event.</sub>

### The host dashboard

Everything the host needs on one screen: the live count, the round controls, and a short list of messages that need a decision. A badge on each tab counts what's new there since you last looked, so new questions or votes don't go unnoticed while you run a round.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/dashboard-dark.png">
  <img alt="Host dashboard: a nominations leaderboard on the left, round controls and a 'Needs a decision' list on the right" src="docs/screenshots/dashboard.png" width="100%">
</picture>

In this sample, _"Maya"_ matched two nominees, so meetdo didn't guess. It shows its best suggestion and lets the host count it, pick someone else, add a new nominee, or mark it _not a nomination_. Each decision is remembered for the rest of the round.

### The presenter screen

Made to be read from the back of a room. The join code and a QR code sit in the corner, and results update as people take part. It shows whatever the host puts on it: a nomination round, a poll, the top questions or a quiz.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/presenter-dark.png">
  <img alt="Presenter screen with a large nominations leaderboard and a yellow join ticket with code and QR code" src="docs/screenshots/presenter.png" width="100%">
</picture>

<table>
  <tr>
    <td width="50%"><img alt="Presenter screen showing poll results with letters A to D and the hint 'Type A, B, C or D in the chat'" src="docs/screenshots/presenter-poll.png"></td>
    <td width="50%"><img alt="Presenter screen showing the top questions ranked by upvotes" src="docs/screenshots/presenter-qa.png"></td>
  </tr>
  <tr>
    <td align="center"><sub>A poll. People vote on their phone or type a letter in the chat.</sub></td>
    <td align="center"><sub>The most upvoted questions.</sub></td>
  </tr>
</table>

### On the audience's phone

People scan the QR code or type the code at your meetdo address. No app, no sign-up, and their name is optional. The page opens on whatever the host has on the big screen, with anything else that's open under **Also running**. People can add or change their name at any time from **Posting as**.

<table>
  <tr>
    <td width="25%" align="center"><img alt="Phone screen after sending a nomination, with the open poll under 'Also running'" src="docs/screenshots/audience.png" width="200"></td>
    <td width="25%" align="center"><img alt="Phone screen showing a poll with four options" src="docs/screenshots/phone-poll.png" width="200"></td>
    <td width="25%" align="center"><img alt="Phone screen showing questions with upvote buttons" src="docs/screenshots/phone-qa.png" width="200"></td>
    <td width="25%" align="center"><img alt="Phone screen in a quiz with a countdown and the player's answer locked in" src="docs/screenshots/phone-quiz.png" width="200"></td>
  </tr>
  <tr>
    <td align="center"><sub>Send a nomination</sub></td>
    <td align="center"><sub>Vote in a poll</sub></td>
    <td align="center"><sub>Ask and upvote questions</sub></td>
    <td align="center"><sub>Play a quiz</sub></td>
  </tr>
</table>

### On your live stream

A see-through leaderboard you can add to OBS, StreamYard or any tool that takes a "browser source". (The purple background below stands in for your video.)

<img alt="Transparent leaderboard overlay on top of a stand-in video background" src="docs/screenshots/overlay.png" width="100%">

### Q&A for the host

Sort by popular or recent, star a question to put it on the big screen, reply, mark it answered, or dismiss it. Turn on **Approve questions before they show** if you want to check questions before anyone sees them.

<img alt="Q&A dashboard listing questions with upvote counts and buttons to star, mark answered, reply or dismiss" src="docs/screenshots/qa-admin.png" width="100%">

### Quizzes

Write the questions, open the lobby, and move through them at your own pace. Every question has a timer, quicker correct answers earn more points, and any question can count double or triple. The leaderboard can come up between questions, and the podium shows the top three at the end.

<img alt="Quiz host screen with the live question, a countdown, how many players have answered, and buttons to end the question or finish the quiz" src="docs/screenshots/quiz-admin.png" width="100%">

<table>
  <tr>
    <td width="50%"><img alt="Presenter screen showing a double-points quiz question with a countdown and four lettered answers" src="docs/screenshots/presenter-quiz.png"></td>
    <td width="50%"><img alt="Presenter screen showing the final podium with first, second and third place and the rest of the ranking below" src="docs/screenshots/presenter-podium.png"></td>
  </tr>
  <tr>
    <td align="center"><sub>A question on the big screen, with the timer and how many have answered.</sub></td>
    <td align="center"><sub>The podium at the end.</sub></td>
  </tr>
</table>

<details open>
<summary><b>More screens: event report and chat sources</b></summary>
<br>

**Event report.** Messages per minute, where they came from, how people were told apart, how each nomination was decided (by the rules, the AI or the host), and totals for Q&A, polls and quizzes. You can download it all as a CSV file.

<img alt="Event report with a messages-per-minute chart, messages by source, nominations summary and Q&A and poll totals" src="docs/screenshots/analytics.png" width="100%">

**Chat sources.** Connect where the chat happens. If a connection drops and reconnects, repeated messages are ignored, so you can safely run two sources for the same chat as a backup.

<img alt="Chat sources page listing Zoom RTMS, Zoom webhook, browser extension, Microsoft Teams, YouTube Live, Discord, Twitch, Restream and Facebook Live, each marked with what it needs and whether it has been tested live" src="docs/screenshots/sources.png" width="100%">

</details>

## What's ready

Everything below is built and covered by tests. The chat sources still need trying against the real platforms: [Chat source status](#chat-source-status) shows which ones have received real chat so far.

- Nomination rounds with categories, nominee lists and nicknames
- Review list for unclear names, plus merging duplicates, renaming, adding nicknames and removing any message from the count
- Q&A with upvotes, moderation, host replies and questions from chat
- Polls: multiple choice, word cloud, rating and open text, with chat letter votes
- Quizzes with a lobby, timed questions, speed scoring and a podium
- Audience page: join by code or QR
- Presenter screen and stream overlay
- Event report, results CSV and full audit CSV
- A meeting bot that joins Google Meet, Teams or Zoom meetings and reads the chat
- Zoom webinar and meeting chat: webhook or Realtime Media Streams (RTMS)
- YouTube Live, Twitch, Discord and Facebook Live chat
- Restream: one connection for every chat it collects (YouTube, Twitch, Facebook, LinkedIn, X, Kick and more)
- Microsoft Teams meeting chat (through Microsoft Graph)
- Browser extension for Zoom on the web, Google Meet, Teams on the web and Skool
- Import a saved chat file (Zoom "Save chat", or `Name: message` lines)
- Optional AI help with messy names
- Docker image and Compose file
- Light and dark themes

What changed in each release is in the [changelog](CHANGELOG.md).

## Run it yourself

meetdo is one small program. It runs on your computer or a server, and keeps everything in one database file.

### Option 1: On your computer with Node.js (recommended)

You'll need [Node.js](https://nodejs.org) 22 or newer (26 is what the project uses, see `.nvmrc`).

**1. Install and start meetdo**

```bash
git clone https://github.com/kaitzekos/meetdo.git
cd meetdo
npm install     # download what meetdo needs
npm run build   # prepare the app
npm start       # start it on http://localhost:3000
```

**2. Host an event.** Open **http://localhost:3000** and choose **Host an event**.

**3. Share it publicly.** In the dashboard, open **Links and settings** and press **Share publicly**.

The first time, meetdo downloads Cloudflare's free tunnel program (`cloudflared`). That is normal and can take a minute. If your computer asks whether to allow it, allow it.

**That's it.** meetdo gets a free `https://…trycloudflare.com` address from Cloudflare (no account needed), and every join link and QR code switches to it, the presenter screen included. People can now join from anywhere.

Data is stored in `apps/server/data/`.

> [!TIP]
> The public address lasts while meetdo keeps running and changes each time you share. For a permanent address, put meetdo on a server and set `PUBLIC_URL`.
>
> Without sharing, `localhost` only works on your own computer, so meetdo puts your computer's Wi-Fi address (for example `http://192.168.1.20:3000`) in the join link instead. Phones on the same Wi-Fi can join that way.

### Option 2: With Docker

You'll need [Docker](https://docs.docker.com/get-docker/). Then run:

```bash
git clone https://github.com/kaitzekos/meetdo.git
cd meetdo
cp .env.example .env
docker compose up -d
```

Open **http://localhost:3000** and choose **Host an event**. Your data is kept in the `meetdo-data` volume. **Share publicly** works here too, and the image already includes Cloudflare's tunnel program.

Or run the published image without downloading the code:

```bash
docker run -d --name meetdo --restart unless-stopped -p 3000:3000 -v meetdo-data:/data ghcr.io/kaitzekos/meetdo:latest
```

Use a version tag such as `ghcr.io/kaitzekos/meetdo:0.1.0` to stay on one release. To change settings, add `--env-file .env` with your own copy of [`.env.example`](.env.example).

Guides: [Docker](docs/deploy/docker.md) (backups and upgrades) · [Railway](docs/deploy/railway.md) · [Fly.io](docs/deploy/fly.md) · [Cloudflare Tunnel](docs/deploy/cloudflare-tunnel.md) (a public HTTPS address without opening ports)

> [!IMPORTANT]
> **Back up your data folder** (`/data` in Docker). It holds every event and the secret key that protects your chat connections. If that key (`APP_SECRET`) is lost or changed, saved connection secrets can't be read and have to be entered again.

### Settings

All settings are environment variables, and all are optional. The full list, with comments, is in [`.env.example`](.env.example).

| Variable            | Default                      | What it does                                                                                                                                      |
| ------------------- | ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| `PORT`              | `3000`                       | The port meetdo listens on. (With Docker Compose, change `MEETDO_PORT` instead.)                                                                  |
| `DATA_DIR`          | `./data` (`/data` in Docker) | Where the database and secret key are kept.                                                                                                       |
| `CREATE_PASSWORD`   | _(none)_                     | If set, people need this password to create an event. **Recommended on a public server.**                                                         |
| `EVENT_TTL_DAYS`    | `30`                         | Events with no activity for this many days are deleted, unless the host ticks **Keep this event**.                                                |
| `APP_SECRET`        | _(generated)_                | Key that encrypts saved connection secrets. If unset, one is generated in `DATA_DIR`. Keep it stable.                                             |
| `PUBLIC_URL`        | _(none)_                     | This server's public HTTPS address. Needed by webhook connectors such as Microsoft Teams.                                                         |
| `TRUST_PROXY`       | _(off)_                      | Set this behind a reverse proxy or tunnel, so rate limits see real visitor addresses. `true`, a hop count, or a list of proxy IPs or CIDR ranges. |
| `PUBLIC_SHARE`      | _(on)_                       | Set to `off` to remove the dashboard's **Share publicly** button. It is always off when `PUBLIC_URL` is set.                                      |
| `ANTHROPIC_API_KEY` | _(none)_                     | Turns on AI help with names. See [How names are matched](#how-names-are-matched).                                                                 |
| `ANTHROPIC_MODEL`   | `claude-opus-5-5`            | The Claude model used for AI matching.                                                                                                            |
| `AI_MATCHING`       | _(on when a key is set)_     | Set to `off` to keep the key but turn off AI matching.                                                                                            |
| `BOT_RUNNER`        | `off`                        | Where meeting bots run: `worker` or `fly`. The bot's own settings are in the [meeting bot guide](docs/connectors/meeting-bot.md#settings).        |

### Events and links

- **Anyone who can reach your server can create an event**, unless you set `CREATE_PASSWORD`.
- **Each event gets a 6-digit code.** The audience types it on the home page, or opens `/e/<code>` directly, for example from the QR code.
- **Creating an event gives you a secret host link.** It's the only way back in as host, so save it. There are no user accounts.
- **Need a helper?** Share the **operator link** from **Links and settings**. Operators can run the event but can't change its settings or delete it. Lost the link, or need to lock a helper out? Press **New operator link**: the old one stops working straight away.
- **Links keep their secret private.** The secret part comes after `#`, so browsers don't send it to the server or write it to proxy logs.
- **Events tidy themselves up.** An event is deleted after 30 days without activity. Tick **Keep this event** to keep it and its results.

## Connect your chat

Each event can have several chat sources. Chat always feeds nominations. You can also let it feed Q&A and polls under **Links and settings**:

- **Chat questions go to Q&A:** messages starting with `Q:` become questions. So do messages ending in `?` while no nomination round is open.
- **Chat letters vote in polls:** a reply of just `A`, `B`, `C`… votes in the open multiple-choice poll.

### Zoom webinars and meetings

meetdo receives each Zoom chat message the moment it's sent.

1. In the [Zoom App Marketplace](https://marketplace.zoom.us), create or open an app that supports **Event Subscriptions**, and copy its **Secret Token**.
2. In meetdo, open **Chat sources**, choose **Zoom webhook**, and paste the token.
3. meetdo shows an **endpoint URL**. In your Zoom app, add an event subscription, paste that URL and press **Validate**.
4. Subscribe to **Webinar → Chat message sent** and **Meeting → Chat message sent**, then save.

The source card turns to **Receiving** when the first message arrives.

The webhook is the simplest option, but there are two more: Zoom's **Realtime Media Streams (RTMS)**, and the **meeting bot** for meetings on your own account. The [Zoom guide](docs/connectors/zoom.md) compares all three and walks through each setup.

> [!WARNING]
> Zoom has to reach your meetdo server over **public HTTPS**, so this won't work from `localhost`. Zoom also only sends chat events once **in-meeting chat DLP** is turned on for the account.

### Streams, Teams and other platforms

Pick the platform in **Chat sources** and follow the steps on screen. Each one has a full setup guide:

| Platform                                     | What you need                                                                       | Guide                                                        |
| -------------------------------------------- | ----------------------------------------------------------------------------------- | ------------------------------------------------------------ |
| YouTube Live                                 | A Google Cloud API key. Works for any public stream.                                | [youtube.md](docs/connectors/youtube.md)                     |
| Twitch                                       | A Twitch app and a user token                                                       | [twitch.md](docs/connectors/twitch.md)                       |
| Discord                                      | A bot added to your server, reading one text channel                                | [discord.md](docs/connectors/discord.md)                     |
| Restream                                     | A Restream account, for one feed of every chat it collects                          | [restream.md](docs/connectors/restream.md)                   |
| Microsoft Teams                              | A Microsoft Entra app with admin consent, and `PUBLIC_URL` set                      | [teams.md](docs/connectors/teams.md)                         |
| Facebook Live                                | A Meta app and a Page access token. Using it with any Page needs Meta's App Review. | [facebook.md](docs/connectors/facebook.md)                   |
| Google Meet, Teams or Zoom meeting (bot)     | The meeting bot worker running next to meetdo. The host admits the bot.             | [meeting-bot.md](docs/connectors/meeting-bot.md)             |
| Google Meet, Skool, Zoom or Teams on the web | The meetdo browser extension (Chrome, Edge or another Chromium browser)             | [browser-extension.md](docs/connectors/browser-extension.md) |

> [!CAUTION]
> The browser extension reads the chat panel on screen. Some platforms don't allow that in their terms (Skool, for example), and people may expect their messages to stay inside the meeting. Only use it where you have permission, and tell participants their chat is being collected.

### Chat source status

Each source is marked tested live once it has received real chat from the real platform. The dashboard shows the same label in **Chat sources**. Until then a source has passed its unit tests, but nobody has seen it work end to end.

| Source                                  | Tested live |
| --------------------------------------- | ----------- |
| Discord                                 | Not yet     |
| YouTube Live                            | Not yet     |
| Meeting bot on Google Meet              | Not yet     |
| Meeting bot on Teams                    | Not yet     |
| Browser extension on Google Meet        | Not yet     |
| Zoom RTMS                               | Not yet     |
| Zoom webhook                            | Not yet     |
| Microsoft Teams (Graph)                 | Not yet     |
| Twitch, Restream, Facebook Live         | Not yet     |
| Browser extension on Zoom, Teams, Skool | Not yet     |
| Meeting bot on Zoom (own account)       | Not yet     |

### A saved chat file

Already have the chat? Open a nomination round, then **Nominees and chat logs**, and paste or upload it. Zoom "Save chat" files and plain `Name: message` lines both work. Messages already counted are skipped, so importing the same file twice is safe.

### People's phones

Nothing to set up. Anyone with the code can take part from the audience page. Turn off **Nominations from the audience page** in **Links and settings** if you only want chat to count.

### Your own tool

Anything that can send an HTTP request can feed meetdo. See the [ingest API](#ingest-api).

---

<div align="center">

_Everything below is technical reference._

</div>

## For developers

### Architecture

```mermaid
flowchart LR
    subgraph Sources
        W["Webhooks and streams<br/>Zoom webhook · Zoom RTMS<br/>Teams (Graph)"]
        L["Pull drivers<br/>YouTube · Twitch · Discord<br/>Restream · Facebook Live"]
        X["Ingest API clients<br/>Browser extension · meeting bot"]
        I["Chat log import"]
        A["Audience page"]
    end
    W & L & X & I & A --> N["Normalize to<br/>NormalizedChatMessage"]
    N --> S[("SQLite<br/>raw_messages<br/>idempotent insert")]
    S --> R["Ingest routers<br/>Q&A → polls → nominations"]
    R --> M["Nominations:<br/>extract → match → tally"]
    M -. "uncertain" .-> AI["Claude matcher<br/>(optional, batched)"]
    M -. "still uncertain" .-> Q["Review queue"]
    R & M --> H["Socket.IO hub"]
    H --> D["Dashboard"] & PR["Presenter"] & O["Overlay"] & PH["Phones"]
```

Every source turns its platform's messages into one shape, `NormalizedChatMessage` ([`packages/shared/src/chat.ts`](packages/shared/src/chat.ts)). Messages are stored once, keyed on the platform's message id or a content hash, so a retry, a reconnect or a double import never counts twice. Then each feature module's **ingest router** gets a chance to act on the message, in order: a `Q:` message becomes a question, a single letter becomes a poll vote, and everything else goes on to nominations.

### Stack

| Layer             | Tools                                                                                 |
| ----------------- | ------------------------------------------------------------------------------------- |
| Web app           | React 19, React Router, Vite, Tailwind CSS v4, GSAP, Socket.IO client                 |
| Server            | Fastify 5, Socket.IO, Drizzle ORM, better-sqlite3, Zod 4                              |
| Browser extension | Plain JavaScript, Manifest V3, no build step                                          |
| AI (optional)     | Anthropic SDK, structured output validated with Zod                                   |
| Tooling           | TypeScript (strict), npm workspaces, Vitest, ESLint, Prettier, GitHub Actions, Docker |

### Repository layout

```
meetdo/
├── apps/
│   ├── server/              Fastify API, Socket.IO hub, SQLite
│   │   ├── drizzle/         SQL migrations
│   │   └── src/
│   │       ├── modules/     feature modules: events, connectors, ai, qa, polls, quiz, nominations, analytics
│   │       ├── connectors/  Zoom webhook and RTMS, Teams, Facebook, chat-log parser; pull/ has YouTube, Twitch, Discord, Restream
│   │       ├── domain/      pure logic: name matching, ballot tallying, quiz scoring
│   │       ├── ai/          Claude matcher (batching, structured output)
│   │       ├── ingest/      idempotent message store and router chain
│   │       └── realtime/    socket hub and room broadcasting
│   ├── web/                 React app
│   │   └── src/
│   │       ├── routes/      Home, Audience, Present, Overlay, Admin
│   │       ├── features/    nominations, qa, polls, quiz, connectors, analytics, settings
│   │       └── modules/     registry of admin tabs, audience panels and presenter views
│   ├── extension/           Chromium extension that reads web meeting chat
│   └── meeting-bot/         Bot worker that joins Meet, Teams and Zoom to read chat (Playwright)
├── packages/
│   └── shared/              Zod schemas and types shared by server and web
└── docs/
    ├── connectors/          setup guide for each chat source
    └── deploy/              Docker, Railway, Fly.io, Cloudflare Tunnel
```

### Feature modules

Features plug in without touching each other. On the server, a module is a `MeetdoModule` ([`apps/server/src/modules/types.ts`](apps/server/src/modules/types.ts)) that can add HTTP routes, socket handlers, a snapshot for newly joined clients, and a startup hook. It can also register an ingest router. On the web side, a feature adds admin tabs, audience panels and presenter views to [`apps/web/src/modules/index.ts`](apps/web/src/modules/index.ts).

Chat connectors plug in the same way. A push connector adds a webhook route. A pull connector registers a driver with `registerPullDriver`, and enabled pull connectors restart by themselves when the server restarts.

### Development

```bash
npm ci
npm run dev
```

- **Server:** http://localhost:3000 (Fastify, Socket.IO, SQLite in `apps/server/data`)
- **Web app:** http://localhost:5173 (Vite). It forwards `/api`, `/hooks` and `/socket.io` to the server. Open this one while you work.

`npm run dev` starts both on every OS. If another app already answers on port 3000, the server moves to the next free port, and the web app follows it. To run them separately, use `npm run dev:server` and `npm run dev:web`. To point the web app at another server, set `MEETDO_SERVER`, for example `MEETDO_SERVER=http://localhost:3250 npm run dev:web`.

> [!TIP]
> If `npm ci` fails while building better-sqlite3 (common on Windows without the Visual Studio C++ tools), run `npm ci --ignore-scripts` instead. better-sqlite3 ships prebuilt binaries, so it still works.

| Script                                           | Does                                                     |
| ------------------------------------------------ | -------------------------------------------------------- |
| `npm test`                                       | Unit and integration tests (Vitest)                      |
| `npm run typecheck`                              | `tsc` in every workspace                                 |
| `npm run lint`                                   | ESLint                                                   |
| `npm run format`                                 | Prettier                                                 |
| `npm run build`                                  | Builds the web app, then bundles the server with esbuild |
| `npm run db:generate --workspace @meetdo/server` | Generates a Drizzle migration after a schema change      |

CI runs lint, typecheck, tests and build on every push and pull request. See [CONTRIBUTING.md](CONTRIBUTING.md) before opening one.

### How names are matched

Name handling is pure and fully unit-tested ([`apps/server/src/domain/names.ts`](apps/server/src/domain/names.ts)).

1. **Extract a candidate.** Lead-ins like _"I nominate"_, _"my vote is for"_ and _"voting for"_ are stripped, along with emoji and `@`. A message is treated as chatter, not a name, if it has a link or a `?`, includes common chat words ("hi", "thanks", "can you hear"…) or digits, or runs longer than 5 words.
2. **Match it.** The candidate is normalized (accents, case and punctuation folded) and compared with each nominee's name and aliases, in this order:
   - an exact name or alias (100%)
   - a single word that is the first or last name of exactly one nominee (88%). If it fits several, the message is marked ambiguous.
   - a first name and last initial, like _"Daniel R"_, that fits exactly one nominee (88%). If it fits several, the message is ambiguous. If it fits none, it goes to review and never becomes a new nominee on its own.
   - a close spelling by Jaro–Winkler similarity (auto-applied at ≥ 0.94 when clearly ahead of the runner-up)
3. **Decide.**
   - At **≥ 85% confidence**, the match is applied automatically.
   - Below that, the message goes to the **AI matcher** if it's on, or to the **review queue** if not.
   - A clearly new full name becomes a new nominee.
4. **Tally.** One ballot per participant: **their latest valid submission** ([`ballots.ts`](apps/server/src/domain/ballots.ts)). Messages sent more than 5 seconds before the round was last opened are ignored, so reopening a round starts a fresh window.

**Identity** decides who counts as "one person". From strongest to weakest: the platform's user id, then email, then display name. Display names only count within one platform, so "Ana" on YouTube and "Ana" on Twitch are two people. Audience-page submissions use a random device id and count as weak identity. The dashboard flags rounds that rely on weak identity.

**AI matching** (optional) batches uncertain messages per round, about every 400 ms and up to 40 at a time. It sends them, together with the nominee list, to Claude with a strict output schema. The system prompt treats chat text as untrusted data and tells the model to give low confidence to anything ambiguous, so those cases still reach a person. If the API call fails, the messages fall back to the rule-based matcher. Each round queues at most 400 messages for the AI. Past that, new ones go straight to the review list, and so does any answer that arrives after the round is locked. Only chat text and the nominee list are sent, and only when `ANTHROPIC_API_KEY` is set.

### Ingest API

Push messages from any tool: a script, a bot, or the browser extension.

```http
POST /api/events/{eventId}/ingest
Authorization: Bearer {token}
Content-Type: application/json
```

```json
{
  "messages": [
    {
      "connector": "extension",
      "platformMessageId": "msg-123",
      "senderId": "user-42",
      "senderName": "Ana",
      "text": "I nominate Daniel Reyes",
      "sentAt": 1767225600000
    }
  ]
}
```

- **Token.** Use an ingest token or a staff token. For an ingest token, open **Chat sources**, add a **Browser extension** source, and copy the URL and token it shows. The token is shown once and stored only as a hash. A staff token is the secret in the host or operator link.
- **Fields.** `connector`, `senderName`, `text` and `sentAt` (epoch ms) are required. Send `platformMessageId` whenever you have one, because it makes retries safe. `senderId` or `senderEmail` gives stronger per-person identity.
- **Limits.** Up to 1,000 messages per request and 600 requests a minute.
- **Response.** `{ "accepted": n, "duplicates": n }`. Replaying a batch is harmless.

Other useful endpoints:

| Endpoint                                | Auth  | Purpose                                                             |
| --------------------------------------- | ----- | ------------------------------------------------------------------- |
| `GET /api/health`                       | none  | Health check                                                        |
| `GET /api/public/{code}/board`          | none  | Public nominations leaderboard (names and counts only)              |
| `GET /api/rounds/{roundId}/results.csv` | staff | Nomination results                                                  |
| `GET /api/rounds/{roundId}/audit.csv`   | staff | Every message, its sender and time, and what was decided            |
| `GET /api/events/{eventId}/report.csv`  | staff | The event report                                                    |
| `POST /api/events/{eventId}/import`     | staff | Import a pasted chat log: `{ "text": "...", "date": "2026-12-09" }` |

### Security and privacy

- **No accounts.** Each event has secret links. The **host** link can do everything. The **operator** link runs the event but can't change settings or delete it. Host, operator and ingest tokens are stored only as SHA-256 hashes.
- **Connection secrets** (bot tokens, webhook secrets) are encrypted in the database with a key derived from `APP_SECRET`.
- **Zoom webhooks** are verified with HMAC-SHA256 signatures, and stale timestamps are rejected. **Zoom RTMS** only connects to stream addresses on Zoom's own domains.
- **Rate limits** apply to event creation, code lookup, the public board, ingest and audience submissions. Code lookup is limited much more tightly for wrong codes than for real joins, so a whole room on one Wi-Fi can still get in. Behind a reverse proxy or tunnel, set `TRUST_PROXY` so they see real client addresses. See [the TRUST_PROXY values](docs/deploy/cloudflare-tunnel.md#trust_proxy).
- **Public views** (presenter, overlay, phones) only see names and counts for nominations, never who sent what.
- **Retention.** Idle events are deleted after `EVENT_TTL_DAYS`, unless the host keeps them.
- **Reporting a vulnerability:** see [SECURITY.md](SECURITY.md).

## Questions

<details>
<summary><b>Do my audience members need an account or an app?</b></summary>
<br>
No. In the meeting they just type in the chat as usual. On the audience page they only need the code. Their name is optional.
</details>

<details>
<summary><b>What if someone nominates twice, or spams the chat?</b></summary>
<br>
Each person counts once. If they send another name, their latest one replaces the earlier one. Chatter is ignored, and the full audit shows every message so you can check any result.
</details>

<details>
<summary><b>What happens when meetdo isn't sure about a name?</b></summary>
<br>
It doesn't guess. The message goes to <b>Needs a decision</b> on the dashboard with a suggestion, and one click settles it. Your choice is remembered, so the same spelling is handled automatically for the rest of the round.
</details>

<details>
<summary><b>Do I need AI for this to work?</b></summary>
<br>
No. meetdo works fully without it, using its built-in name rules and the review list. AI is an optional extra that clears up more messy names on its own. If you turn it on, chat text and nominee names are sent to Anthropic's API to be read.
</details>

<details>
<summary><b>Which platforms does it work with?</b></summary>
<br>
It reads chat live from Zoom, Microsoft Teams, YouTube Live, Twitch, Discord and Facebook Live, plus everything Restream collects (including LinkedIn, X and Kick). The browser extension covers Google Meet, Skool, and Zoom or Teams on the web. You can also import a saved chat file from any platform, use the audience page, or send messages through the <a href="#ingest-api">ingest API</a>.
</details>

<details>
<summary><b>Where is my data stored?</b></summary>
<br>
On the machine that runs meetdo, in one SQLite file in its data folder. Nothing is sent anywhere else unless you connect a chat source or turn on AI matching.
</details>

<details>
<summary><b>Can I use it for my business?</b></summary>
<br>
Not under the free license, which covers non-commercial use only. For commercial use, see <a href="#license">License</a>.
</details>

## Contributing

Bug reports and pull requests are welcome. Please read [CONTRIBUTING.md](CONTRIBUTING.md) first.

## License

meetdo is **source-available** under the [PolyForm Noncommercial License 1.0.0](LICENSE.md).

- **Free for any non-commercial use:** personal use, study and hobby projects, and use by charities, schools, public research and government bodies, as the license describes.
- **Commercial use needs permission** from the licensor, Gerald Jay "Kai" Singue Hatad. Please [open an issue](https://github.com/kaitzekos/meetdo/issues) to ask.

If you share meetdo or a changed version, include the license and the [NOTICE](NOTICE) file.

<sub>Copyright © 2026 Gerald Jay "Kai" Singue Hatad.</sub>
