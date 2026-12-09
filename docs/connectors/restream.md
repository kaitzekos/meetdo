# Restream connector

If you multistream with [Restream](https://restream.io), one meetdo source reads every chat Restream collects:
YouTube, Twitch, Facebook (profiles and pages), LinkedIn, X, Kick, Trovo, DLive, Rumble and Discord.

## How it works

- meetdo opens Restream's read-only chat WebSocket, `wss://chat.api.restream.io/ws?accessToken=…`.
- `event` actions become chat messages. Sender ids are namespaced by platform (`twitch:123456`,
  `youtube:UC…`, `kick:98765`), so the same viewer on two platforms counts as two people, and a viewer on one
  platform stays one person. Senders that the platform gives only a name for (LinkedIn, sometimes Facebook) are
  matched by name.
- Restream says its `eventIdentifier` is not unique, so it is not used for de-duplication. YouTube and Twitch
  messages carry their native message id; for the others meetdo de-duplicates by sender, time and text.
- Restream sends a heartbeat about every 45 s. If nothing arrives for 60 s, meetdo reconnects.
- `connection_info` errors (for example `youtube_livechat_ended`) are shown on the card.

## Tokens

Restream access tokens last **1 hour**; refresh tokens last 1 year. With only an access token, the source works
until the token expires and the connection has to be rebuilt. For real events, give meetdo the refresh token and
your app's Client ID and Client secret: it then renews the token whenever it connects and stores the new pair.

Each refresh invalidates the previous access and refresh token. Do not use the same refresh token in another tool
or a second meetdo source.

## Setup

1. Create an application at [developers.restream.io](https://developers.restream.io). Set a redirect URI you
   control (any HTTPS page works; you only need to read the `code` from the address bar). Note the Client ID and
   Client secret. Request chat read access (`chat.read`).
2. Open this URL in a browser, signed in to the Restream account that streams the event:

   ```
   https://api.restream.io/login?response_type=code&client_id=CLIENT_ID&redirect_uri=REDIRECT_URI&state=any-random-text
   ```

3. After you approve, Restream redirects to `REDIRECT_URI?code=…&state=…`. Copy the `code` and exchange it within a
   few minutes:

   ```sh
   curl -X POST https://api.restream.io/oauth/token \
     -H "Content-Type: application/x-www-form-urlencoded" \
     --user CLIENT_ID:CLIENT_SECRET \
     --data "grant_type=authorization_code&redirect_uri=REDIRECT_URI&code=CODE"
   ```

4. The answer contains `access_token` and `refresh_token`. In meetdo, **Chat sources → Add a chat source →
   Restream**: paste both tokens, the Client ID and the Client secret.

### Config fields

| Field          | Required                         | Notes                                     |
| -------------- | -------------------------------- | ----------------------------------------- |
| `accessToken`  | yes, unless refresh is set up    | 1 hour lifetime.                          |
| `refreshToken` | recommended                      | Rotated by meetdo on each renewal.        |
| `clientId`     | with `refreshToken`              |                                           |
| `clientSecret` | with `refreshToken`              | Stored encrypted.                         |

## Troubleshooting

| Card says                                                        | What to do                                                                 |
| ---------------------------------------------------------------- | -------------------------------------------------------------------------- |
| Restream keeps closing the connection… token may have expired    | Add the refresh token and app details, or paste a fresh access token.      |
| Restream rejected the refresh token or app credentials           | The refresh token was used elsewhere or revoked. Repeat steps 2–4.         |
| Connected to Restream, but YouTube reports: youtube_livechat_ended | That platform's chat is over; others keep working.                       |
| Restream went silent (no heartbeat); reconnecting                | Transient; meetdo reconnects on its own.                                   |

Restream only relays chats of channels that are enabled and live in your Restream account.

## Other platforms (future connectors)

Not built yet, listed for whoever picks them up. Check each platform's current terms and docs first.

- **Kick**: has an official public API (developer app + OAuth) with chat event webhooks; until then, read Kick
  through Restream.
- **Trovo** and **DLive**: covered by Restream today; both have their own chat APIs.
- **Facebook Live** and **LinkedIn Live**: their own APIs need app review, so Restream is the practical route.
