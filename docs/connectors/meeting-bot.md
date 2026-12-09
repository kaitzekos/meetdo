# Meeting bot

The meeting bot joins a Google Meet, Microsoft Teams or Zoom meeting as a visible participant, reads the chat and sends it
to your event. You paste the meeting link in meetdo, the host lets the bot in like any guest, and the chat starts arriving.
The bot never turns on a camera or microphone and never posts anything.

> [!IMPORTANT]
> The bot has not been tested against live meetings yet, and Google Meet may refuse it (see [Google Meet](#google-meet)).
> Try it in a test call before you rely on it at an event.

> [!CAUTION]
> Tell participants that a bot is reading the chat. It shows in the participant list under the name you give it.

## How it works

meetdo does not open browsers itself. A separate **bot worker** (`apps/meeting-bot`) does, one Chromium per bot:

1. You add a **Meeting bot** source with the link. meetdo sends the job to the worker.
2. The worker opens the link, types the bot's name, turns off camera and microphone, and asks to join.
3. The host admits the bot. The worker opens the chat panel and forwards every new message to meetdo.
4. When the meeting ends or someone removes the bot, the worker closes the browser and the source turns itself off.

The source card shows each step: **Sending → Joining → Waiting to be let in → Reading chat**. To send the bot back in,
press **Send the bot again**. To pull it out, press **Make the bot leave** or remove the source.

For Meet and Teams the worker reads the chat panel with the same code as the [browser extension](browser-extension.md),
so a fix to one fixes both. For Zoom it uses the Zoom Meeting SDK's chat events.

## Run it

### With Docker Compose

1. Pick a secret of at least 16 characters, for example with `openssl rand -base64 24`.
2. Add to `.env`:

   ```sh
   BOT_RUNNER=worker
   BOT_WORKER_SECRET=your-secret
   ```

3. Start meetdo with the `bot` profile:

   ```sh
   docker compose --profile bot up -d
   ```

Compose already points meetdo at the worker (`http://bot:3100`) and the worker back at meetdo (`http://meetdo:3000`).

### With Node.js (development)

Install a browser once with `npx playwright install chromium`. Then run the worker and meetdo in two terminals:

```sh
BOT_WORKER_SECRET=your-secret npm start --workspace @meetdo/meeting-bot
BOT_RUNNER=worker BOT_WORKER_URL=http://127.0.0.1:3100 BOT_WORKER_SECRET=your-secret npm run dev
```

On Windows PowerShell, set the variables with `$env:BOT_WORKER_SECRET='your-secret'` first.

### One-shot mode

With `BOT_JOB` set to a job as JSON, the worker runs that one bot and exits when it leaves. This is how meetdo starts bots
on Fly.io: with `BOT_RUNNER=fly`, each bot gets its own Machine that destroys itself afterwards. See
[Deploy on Fly.io](../deploy/fly.md#meeting-bots-on-flyio).

## Settings

On the meetdo server:

| Variable                       | What it does                                                                        |
| ------------------------------ | ----------------------------------------------------------------------------------- |
| `BOT_RUNNER`                   | `off` (default), `worker` or `fly`                                                  |
| `BOT_WORKER_URL`               | Address of the worker, for `worker`                                                 |
| `BOT_WORKER_SECRET`            | Shared secret, for `worker`                                                         |
| `MAX_BOTS`                     | Bots in meetings at once across all events. Default 2                               |
| `BOT_FLY_APP`, `FLY_API_TOKEN` | For `fly`: the Fly app bots run in and a deploy token for it                        |
| `BOT_CALLBACK_URL`             | Address bots use to reach meetdo. Default: `PUBLIC_URL`, or `http://127.0.0.1:PORT` |

On the worker:

| Variable                          | What it does                                                                                          |
| --------------------------------- | ----------------------------------------------------------------------------------------------------- |
| `BOT_WORKER_SECRET`               | Must match meetdo's. Required in server mode                                                          |
| `PORT`                            | Default 3100                                                                                          |
| `MAX_BOTS`                        | Bots this worker runs at once. Default 2. Each one is a Chromium using about 500 MB to 1 GB of memory |
| `BOT_HEADLESS`                    | `false` shows the browser window. The Docker image sets it, with a virtual screen                     |
| `BOT_BROWSER`                     | `chromium` (bundled), `chrome` or `msedge`. Default: the first that works                             |
| `BOT_ADMIT_MINUTES`               | How long the host has to admit the bot. Default 10                                                    |
| `BOT_MAX_HOURS`                   | The bot leaves after this long, whatever happens. Default 6                                           |
| `ZOOM_SDK_KEY`, `ZOOM_SDK_SECRET` | Zoom Meeting SDK keys, for Zoom meetings                                                              |

## Platforms

### Google Meet

The bot joins as a signed-out guest and asks to join; someone in the call admits it. Meet refuses headless browsers, so the
worker must run with `BOT_HEADLESS=false` (the Docker image does). Meet also checks whether a browser is automated. meetdo
does not try to hide that, so Google may still turn the bot away. If it does, the card says so. Use the browser extension
on the host's computer instead.

Meetings that only allow accounts from the host's organization never let guests in.

### Microsoft Teams

The bot chooses **Continue on this browser**, types its name and waits in the lobby. The organizer's tenant must allow
anonymous users to join meetings (Teams admin center → Meetings → Meeting policies → **Anonymous users can join a meeting**).

### Zoom

Meetings only, on the Zoom account the SDK keys belong to. See the [Zoom guide](zoom.md#2-meeting-bot-meetings-on-your-own-account).
For other people's meetings and for webinars, use Zoom RTMS or the webhook.

## Troubleshooting

**"The meeting bot is not set up on this server."** `BOT_RUNNER` is `off`. Set it and run the worker.

**"Can't reach the bot worker."** Check `BOT_WORKER_URL` and that the worker is running. In Compose, start the `bot` profile.

**"All 2 bots are in meetings."** `MAX_BOTS` is reached. Make one bot leave, or raise the limit on the server and the worker.

**"Google Meet would not let the bot ask to join."** The link is wrong, the meeting only allows its organization's accounts,
or Google refused the bot's browser. Check that the worker runs headed.

**"Nobody let the bot in."** Nobody admitted the bot within `BOT_ADMIT_MINUTES`. Send it again and admit it.

**The card says Reading chat, but nothing arrives.** The platform may have changed its chat panel. The selectors live in
`apps/extension/platforms/meet.js` and `teams.js`. The worker log shows each step.

**"No usable browser."** Run `npx playwright install chromium`, install Chrome or Edge, or use the Docker image.
