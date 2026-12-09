# Facebook Live connector

The `facebook` connector reads comments on a live video on a Facebook **Page**, as viewers post them. It doesn't need
`PUBLIC_URL`, because meetdo opens the connection to Facebook itself.

## What it needs

| Requirement | Notes |
| --- | --- |
| A Meta app | Created at developers.facebook.com. |
| A **Page access token** with `pages_read_engagement` and `pages_read_user_content` | Use a long-lived Page token. A short-lived user token expires within hours. |
| **App Review** for those permissions | Without App Review the app is in development mode, and only people with a role on the app (and Pages they manage) work with it. To use it with any Page and see all commenters, Meta has to approve the permissions through App Review. Business verification may also be required. |
| The **live video id** | The id of the `LiveVideo` object, not the id of the Page post. |

## Setup

1. Create a Meta app and add the **Facebook Login for Business** (or Facebook Login) product.
2. In Graph API Explorer, pick the app, request `pages_show_list`, `pages_read_engagement` and
   `pages_read_user_content`, and get a **Page** access token for the Page that goes live. Exchange it for a long-lived
   token, as described in Meta's docs.
3. Create or schedule the live video. To find its id, run this with the Page token:

   ```
   GET /{page-id}/live_videos?fields=id,title,status
   ```

   Copy the `id` of the broadcast.
4. In the meetdo dashboard, go to **Sources → Facebook Live**, paste the token and the live video id, and save.

## How it works

- meetdo opens the Server-Sent Events stream:
  `https://streaming-graph.facebook.com/{live-video-id}/live_comments?access_token=…&comment_rate=ten_per_second&fields=id,from{name,id},message,created_time`.
  It parses the stream with a small built-in parser. Each `data:` event is one comment, and `: ping` lines keep the
  connection alive.
- If no bytes (not even pings) arrive for 60 seconds, meetdo drops the connection and reconnects. When the stream
  ends or fails, meetdo reconnects with jittered exponential backoff that starts at 2 seconds and is capped at 5
  minutes.
- If the stream fails 3 times in a row with "not available" errors (HTTP 404 or Graph error code 100), meetdo switches
  to polling. It calls
  `GET https://graph.facebook.com/{live-video-id}/comments?order=reverse_chronological&filter=stream&live_filter=no_filter&since=…`
  every 3 seconds.
- Errors:
  - **Expired or revoked token** (code 190 or 102): the card shows an error and meetdo stops retrying. Paste a fresh
    token and save to restart.
  - **Missing permission** (code 10 or 200–299): same as an expired token, with a message naming the permissions.
  - **Rate limits** (codes 4, 17, 32, 613, 80001 or HTTP 429): meetdo waits at least a minute (jittered, growing)
    before retrying.
- Each comment is stored once, keyed on its comment id. Sender id is `from.id`, sender name is `from.name`.
- Tokens are stored encrypted, never logged, and never shown in status messages.

## Limits and caveats

- Facebook leaves out `from` when the token can't see who commented. This usually happens before App Review, or for
  commenters who aren't connected to the app. Those comments show as "Facebook viewer" and **share one identity**,
  so for nominations they count as a single voter.
- The streaming endpoint delivers comments posted while meetdo is connected. Polling mode also picks up comments
  from the minute before the connector started.
- Not verified against Meta's current docs (the reference page wasn't reachable): the `comment_rate` values
  (`one_per_two_seconds`, `ten_per_second`, `one_hundred_per_second`) and whether `fields` is honoured on the stream.
  If Facebook rejects the stream parameters, the connector falls back to polling.
