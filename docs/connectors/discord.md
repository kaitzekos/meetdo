# Discord connector

A Discord bot reads one text channel of your server through the Gateway (API v10) and feeds it into meetdo.

## How it works

1. meetdo calls `GET /channels/{id}` with the bot token to check the token and that the bot can see the channel.
2. It connects to `wss://gateway.discord.gg/?v=10&encoding=json`, heartbeats at the interval Discord asks for
   (first beat jittered), and identifies with the intents `GUILD_MESSAGES` and `MESSAGE_CONTENT` (33280).
3. `MESSAGE_CREATE` events from the chosen channel become chat messages. Bots, webhooks and system messages (joins,
   pins, boosts) are ignored. The sender id is the Discord user id; the name is the server nickname, else the
   global display name, else the username.
4. If a heartbeat is not acknowledged, or Discord asks for a reconnect, meetdo resumes the session on the
   `resume_gateway_url`, so missed events are replayed. Other drops reconnect with jittered exponential backoff.

## Setup

1. Create an application at [discord.com/developers/applications](https://discord.com/developers/applications).
2. **Bot** page: **Reset Token** and copy it. Under **Privileged Gateway Intents**, turn on **Message Content
   Intent**. (Bots in 100 or more servers need Discord's approval for this intent.)
3. **OAuth2 → URL Generator**: scope `bot`, permissions **View Channels** and **Read Message History**. Open the
   generated link and add the bot to your server. If the channel is private, give the bot's role access to it.
4. In Discord, **User Settings → Advanced → Developer Mode** on, then right-click the channel → **Copy Channel ID**.
5. In meetdo, **Chat sources → Add a chat source → Discord channel**: paste the token and channel id.

### Config fields

| Field       | Required | Notes                         |
| ----------- | -------- | ----------------------------- |
| `botToken`  | yes      | Stored encrypted.             |
| `channelId` | yes      | One text channel per source. |

Add one source per channel if you want to read several channels. Threads have their own channel id.

## Limits

- One gateway connection per source. Discord allows 1000 identifies per bot per day, far more than restarts need.
- Messages sent while meetdo is down for longer than the resume window are not fetched afterwards.

## Troubleshooting

| Card says                                       | What to do                                                                   |
| ----------------------------------------------- | ---------------------------------------------------------------------------- |
| Discord rejected the bot token                  | Reset the token and paste the new one.                                       |
| The bot cannot see that channel                 | Invite the bot and give it View Channels and Read Message History there.     |
| Turn on Message Content Intent…                 | Bot page → Privileged Gateway Intents → Message Content Intent, then re-enable the source. |
| Discord connection closed (code …); reconnecting | Transient; meetdo resumes or reconnects on its own.                         |
| Connected, but nothing arrives                  | Check the channel id, and that people post in that channel, not a thread.    |
