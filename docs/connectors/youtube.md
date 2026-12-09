# YouTube Live connector

Reads the live chat of a YouTube stream and feeds it into meetdo (nominations, Q&A, polls). It uses your own
Google Cloud API key, so you need no YouTube account access for public streams.

## How it works

1. meetdo looks up the video (`videos.list`, part `liveStreamingDetails`) to find its `activeLiveChatId`.
2. It then polls `liveChatMessages.list` with the `nextPageToken` from the previous answer, waiting at least
   `pollingIntervalMillis` (and at least the configured floor, 5 s by default) between calls.
3. Text messages, Super Chat comments and member milestone comments become chat messages. The sender id is the
   author's channel id, so one viewer stays one person even if they change their display name.

The first poll also returns up to 75 recent messages, so a restart does not lose what was said meanwhile.
Duplicates are dropped by message id.

YouTube also has `liveChatMessages.streamList`, a server-streaming method. Google documents it only as a gRPC
stream (HTTP/2 + protobuf) with no plain HTTP/JSON form, so meetdo polls `list` instead to avoid extra
dependencies. Both cost the same quota per call.

## Setup

1. In [Google Cloud Console](https://console.cloud.google.com/), create or pick a project.
2. **APIs & Services → Library**: enable **YouTube Data API v3**.
3. **APIs & Services → Credentials → Create credentials → API key**. Restrict the key to YouTube Data API v3.
4. In meetdo, open **Chat sources → Add a chat source → YouTube Live**, paste the stream link (watch,
   `youtu.be` or `/live/` link, or the bare 11-character video id) and the API key.

You can add the source before the stream starts. The card shows "Waiting for the stream to go live" and checks
once a minute (1 quota unit per check).

### Private, unlisted-with-restrictions or members-only chats

An API key can only read public live chats. For private, members-only or paygated chats, paste an OAuth 2.0
access token with one of the scopes `youtube.readonly`, `youtube` or `youtube.force-ssl` for an account that can
see the chat. Google access tokens expire after about an hour, so this is only practical for short sessions;
when the token expires the card shows "YouTube rejected the OAuth token".

### Config fields

| Field         | Required          | Notes                                                                   |
| ------------- | ----------------- | ----------------------------------------------------------------------- |
| `videoId`     | yes (or `liveChatId`) | Video id or link.                                                    |
| `apiKey`      | yes (or `oauthToken`) | Stored encrypted, never shown again.                                 |
| `oauthToken`  | no                | Replaces the key when set.                                              |
| `liveChatId`  | no                | Skip the video lookup (API only; not in the dashboard form).            |
| `pollSeconds` | no                | Minimum seconds between polls. Default 5.                               |

## Quota

- `liveChatMessages.list`: 5 units per call. `videos.list`: 1 unit.
- Default quota: 10,000 units per day per Google Cloud project, reset at midnight Pacific time.
- At the default 5 s floor one stream uses about 720 calls, 3,600 units, per hour. That is a bit under three hours
  of chat per day on the default quota.
- For long or parallel events, raise **Seconds between checks** (10 s doubles the time), use a separate Google
  Cloud project per event, or request more quota from Google (YouTube API Services audit form).

When the quota runs out the card shows "YouTube quota exceeded; retrying in 15 min" and keeps retrying.

## Troubleshooting

| Card says                                       | What to do                                                                           |
| ----------------------------------------------- | ------------------------------------------------------------------------------------ |
| YouTube rejected the API key                    | Copy the key again; check its API restrictions include YouTube Data API v3.           |
| Enable "YouTube Data API v3"…                   | The API is not enabled in the key's project.                                         |
| YouTube will not share this chat with this key  | The chat is private or members-only: use an OAuth token.                              |
| Live chat is turned off for this YouTube stream | Turn chat on in YouTube Studio, then disable and re-enable this source.               |
| No YouTube video with ID …                      | Wrong link or id, or the video is private.                                           |
| This YouTube stream has ended                   | The stream is over; there is nothing to read.                                        |
| The YouTube live chat has ended                 | Chat closed. Re-enable the source if the stream restarts with a new chat.             |
| YouTube quota exceeded                          | See Quota above.                                                                     |

Messages arrive with a delay of one poll interval (5 s by default) plus YouTube's own chat delay.
