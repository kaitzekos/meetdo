# Twitch connector

Reads a Twitch channel's chat live through [EventSub over WebSocket](https://dev.twitch.tv/docs/eventsub/handling-websocket-events/),
subscribed to `channel.chat.message` v1. No bot needs to join IRC.

## How it works

1. meetdo checks the token at `https://id.twitch.tv/oauth2/validate` (client id, `user:read:chat` scope, user id),
   and looks up the channel id from its name with Helix `GET /users`.
2. It opens `wss://eventsub.wss.twitch.tv/ws` and, after `session_welcome`, creates the subscription with Helix
   `POST /eventsub/subscriptions` (`broadcaster_user_id` = the channel, `user_id` = the token's user).
3. Every `notification` becomes a chat message. The sender id is the chatter's Twitch user id; the message id is
   Twitch's `message_id`, so replays are dropped.
4. `session_keepalive` frames are expected every 30 s. If none arrive within 35 s the connection is treated as
   lost and rebuilt. `session_reconnect` is followed to the new URL; the old socket stays open until the new one
   says welcome, so nothing is missed.
5. The token is checked again every hour (Twitch requires this), which also turns an expired token into a clear
   status.

## Setup

1. Register an application at [dev.twitch.tv/console/apps](https://dev.twitch.tv/console/apps). Any category; the
   OAuth redirect URL only matters for the tool you use to get a token. Copy the **Client ID**.
2. Get a **user access token** with the `user:read:chat` scope, signed in as the account meetdo should read chat
   as (your channel account or a bot account). Options:
   - [Twitch CLI](https://dev.twitch.tv/docs/cli/): `twitch configure` (Client ID + secret), then
     `twitch token -u -s user:read:chat`. Add the CLI's redirect URL (default `http://localhost:3000`) to the app.
   - Any OAuth authorization-code or implicit flow against `https://id.twitch.tv/oauth2/authorize` with
     `scope=user:read:chat`.
3. In meetdo, **Chat sources → Add a chat source → Twitch**: channel name, Client ID, token.

### Config fields

| Field              | Required                       | Notes                                                     |
| ------------------ | ------------------------------ | --------------------------------------------------------- |
| `clientId`         | yes                            | Must be the app that issued the token.                    |
| `userAccessToken`  | yes                            | Scope `user:read:chat`. Stored encrypted.                 |
| `broadcasterLogin` | yes (or `broadcasterId`)       | Channel name.                                             |
| `broadcasterId`    | no                             | Skips the name lookup (API only).                         |
| `botUserId`        | no                             | If set, the token must belong to this user id (API only). |

## Limits

- 3 WebSocket connections with enabled subscriptions per Client ID + user. Using the same token for more than three
  meetdo sources (or other tools) fails with "too many chat connections".
- User access tokens expire; how long depends on the OAuth flow that issued them. meetdo does not refresh Twitch
  tokens, so paste a new one when the card asks, and get a fresh token shortly before a long event.

## Troubleshooting

| Card says                                                 | What to do                                                                      |
| --------------------------------------------------------- | ------------------------------------------------------------------------------- |
| Twitch rejected the user access token (expired or revoked)| Generate a new token with `user:read:chat`.                                     |
| The Twitch token is missing the user:read:chat scope      | Generate the token again and include the scope.                                 |
| This Twitch token was made for a different Client ID      | Paste the Client ID of the app that issued the token.                           |
| No Twitch channel named …                                 | Check the spelling of the channel name.                                         |
| Twitch refused to share this chat                         | Usually a missing scope, or a banned reading account.                           |
| Twitch access was revoked for this token                  | The user disconnected the app on Twitch. Get a new token.                       |
| Twitch connection closed (code 400x); reconnecting        | Transient; meetdo reconnects with backoff and resubscribes.                     |
