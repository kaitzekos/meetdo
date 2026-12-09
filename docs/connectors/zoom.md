# Zoom chat connectors

meetdo can read Zoom meeting and webinar chat in three ways. All three end up in the same place: each chat message becomes a
normalized message that nominations, polls and Q&A can use. Pick one per event (running two at once is harmless but counts
the same message once per route, under different connector names).

|                      | Webhook (`zoom-webhook`)                                                                                  | Panelist bot (`zoom-bot`)                                                                              | RTMS (`zoom-rtms`)                                                                                             |
| -------------------- | --------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------- |
| How it works         | Zoom posts each chat message to meetdo                                                                    | A headless browser joins as a panelist with the Meeting SDK and forwards what it sees                  | meetdo opens a Realtime Media Streams connection and subscribes to chat                                        |
| Chat it sees         | In-meeting and in-webinar chat covered by Zoom's chat events                                              | Everything a panelist sees: Everyone, and Hosts & panelists                                            | Everyone only                                                                                                  |
| Zoom requirements    | Marketplace app with event subscriptions; **Zoom Support must enable in-meeting chat DLP** on the account | Meeting SDK app **in the host's own account** (or an OBF/ZAK token); a panelist invitation for the bot | General app with RTMS scopes; **Developer Pack credits**; the host starts the app each session (or auto-start) |
| meetdo requirements  | Public HTTPS URL                                                                                          | A machine or container that can run Chromium, and outbound access to meetdo                            | Public HTTPS URL; meetdo must stay up for the session                                                          |
| Reliability          | Depends on Zoom delivering events; there are reports of delays and gaps                                   | Good while the browser stays in the meeting; it shows as a participant                                 | Best effort: chat sent while the stream reconnects is lost                                                     |
| Shows in the meeting | No                                                                                                        | Yes, as a panelist named "meetdo chat"                                                                 | Zoom shows that an app is accessing the meeting                                                                |

Rough guidance: use the **webhook** if your account already has chat DLP enabled. Otherwise use the **panelist bot** for webinars
where attendees chat to Hosts & panelists. Use **RTMS** when the audience chats to Everyone and you already have RTMS credits.

---

## 1. Webhook

1. In meetdo, open the event's dashboard, **Sources → Add → Zoom webhook**, paste your app's **Secret Token** and save.
2. In the [Zoom App Marketplace](https://marketplace.zoom.us/), create (or open) a General app. Under **Features → Access**, copy
   the **Secret Token** and turn on **Event Subscriptions**.
3. Add a subscription. Set the **Event notification endpoint URL** to the URL shown on the meetdo card,
   `https://<your meetdo>/hooks/zoom/<connectorId>`, and press **Validate**.
4. Add the events **Webinar → Chat message sent** and **Meeting → Chat message sent**. Save.
5. Ask Zoom Support to enable **DLP for in-meeting chat** on the account. Zoom does not send chat events without it.

The card shows _Connected_ after validation and _Receiving_ once messages arrive.

## 2. Panelist bot

The bot (`apps/zoom-bot`) runs Chromium with Playwright, loads the Zoom Meeting SDK for web (Component View) from Zoom's CDN,
joins the webinar as a panelist, and posts every received chat message to meetdo's ingest endpoint in ~500 ms batches, deduped
by message id, with retries and backoff when meetdo is unreachable.

### Zoom side

1. In the Marketplace, create a **General app** with the **Meeting SDK** feature turned on (or use an existing Meeting SDK app).
   Copy its **Client ID** (SDK key) and **Client secret**.
2. **Create this app in the same Zoom account that hosts the webinar.** Since 2026-02-23 Zoom only lets a Meeting SDK app join
   meetings outside its own account if the app has been reviewed by Zoom and the join carries an
   [OBF token](https://developers.zoom.us/docs/meeting-sdk/auth/) (or a ZAK for a signed-in person). An app in the host's account
   needs neither. If you must join another account's webinar, get an OBF token for a user of that account and set `ZOOM_OBF_TOKEN`.
3. Invite the bot as a **panelist** of the webinar with an email address you control (for example `meetdo-bot@yourdomain`). Set
   that address as `ZOOM_PANELIST_EMAIL`. If the panelist invitation link contains `?tk=...`, set the `tk` value as `ZOOM_PANELIST_TK`.
   Without a panelist seat the bot joins as an attendee and only sees chat that attendees can see.

### meetdo side

In the dashboard, **Sources → Add → Zoom panelist bot**. Copy the **Ingest URL** and the **ingest token** (shown once).

### Run it

With Docker (use the compose `zoom-bot` profile if your deployment has it, or build the image yourself):

```sh
docker build -t meetdo-zoom-bot apps/zoom-bot
docker run --rm --env-file zoom-bot.env meetdo-zoom-bot
```

Without Docker (Node 22.18 or newer, from the repo root after `npm install`):

```sh
npx playwright install chromium   # or have Chrome / Edge installed
MEETDO_URL=https://meetdo.example.com EVENT_ID=... INGEST_TOKEN=... \
ZOOM_SDK_KEY=... ZOOM_SDK_SECRET=... ZOOM_MEETING_NUMBER=81234567890 ZOOM_PASSCODE=... \
ZOOM_PANELIST_EMAIL=meetdo-bot@example.com npm start --workspace @meetdo/zoom-bot
```

Start the bot after the webinar has started (or once panelists can join). It logs a `health:` line every minute and exits when
the meeting closes.

### Environment

| Variable              | Required     | Description                                                                                   |
| --------------------- | ------------ | --------------------------------------------------------------------------------------------- |
| `MEETDO_URL`          | yes          | Base URL of meetdo, e.g. `https://meetdo.example.com`                                         |
| `EVENT_ID`            | yes          | The event id (it is in the ingest URL: `/api/events/<EVENT_ID>/ingest`)                       |
| `INGEST_TOKEN`        | yes          | The connector's ingest token                                                                  |
| `ZOOM_SDK_KEY`        | yes          | Meeting SDK app Client ID                                                                     |
| `ZOOM_SDK_SECRET`     | yes          | Meeting SDK app Client secret. Stays in the bot; only the signed JWT reaches the browser page |
| `ZOOM_MEETING_NUMBER` | yes          | Webinar or meeting ID, digits (spaces and dashes are ignored)                                 |
| `ZOOM_PASSCODE`       | no           | Webinar passcode                                                                              |
| `ZOOM_BOT_NAME`       | no           | Display name, default `meetdo chat`                                                           |
| `ZOOM_PANELIST_EMAIL` | for webinars | Email the bot was invited with as a panelist. Zoom requires an email to join webinars         |
| `ZOOM_PANELIST_TK`    | no           | `tk` value from the panelist's join link                                                      |
| `ZOOM_OBF_TOKEN`      | no           | On-behalf-of token, needed to join outside the SDK app's account                              |
| `ZOOM_ZAK`            | no           | ZAK of a signed-in Zoom user to join as that user. Not allowed together with `ZOOM_OBF_TOKEN` |
| `ZOOM_SDK_VERSION`    | no           | Meeting SDK for web version loaded from `source.zoom.us`, default `6.10.5`                    |
| `ZOOM_BOT_BROWSER`    | no           | `chromium` (Playwright's), `chrome` or `msedge`. Default: try them in that order              |
| `ZOOM_BOT_HEADLESS`   | no           | `false` shows the browser window, for debugging                                               |

Exit codes: `0` meeting ended or stopped by signal; `1` join refused, meetdo rejected the token, no browser, or not admitted
within 2 minutes; `2` configuration problem.

## 3. RTMS (Realtime Media Streams)

When the host starts your app in a meeting or webinar, Zoom sends `meeting.rtms_started` / `webinar.rtms_started` to meetdo.
meetdo then connects to Zoom's signaling WebSocket, opens a media WebSocket subscribed to chat only, answers keep-alives,
reconnects with backoff when a socket drops, and stops on `rtms_stopped` or when Zoom terminates the stream.

### Zoom side

1. Make sure the account has **Zoom Developer Pack credits**: RTMS is not available without them.
2. In the Marketplace, create a **General app (user-managed)**. Copy the **Client ID** and **Client secret**
   (App Credentials) and the **Secret Token** (Features → Access).
3. **Scopes → Add Scopes**: search for "RTMS" and add only the chat scopes you need (`meeting:read:meeting_chat` for meetings,
   and the webinar equivalent for webinars). Zoom does not allow RTMS scopes to be optional.
4. **Features → Access → Event Subscriptions**: add the RTMS events **RTMS started** and **RTMS stopped** (for meetings and/or
   webinars) and set the endpoint URL to `https://<your meetdo>/hooks/zoom-rtms/<connectorId>` (shown on the meetdo card). Validate.
5. Add the app to the host's account. In the meeting or webinar, the host starts the app (or configures auto-start).

### meetdo side

**Sources → Add → Zoom RTMS**, then enter Client ID, Client secret and Secret token. The card shows _Connected_ while the stream
is up and _Receiving_ once chat arrives.

### Limits

- Only chat sent to **Everyone** is delivered. Chat to Hosts & panelists and private chat are not.
- Edits, deletions and reactions are ignored; only new messages count.
- Best effort: Zoom does not replay chat sent while the connection is down.
- Streams live in meetdo's memory. If meetdo restarts during the session, the host must stop and start the app again.

---

## Troubleshooting

**Webhook: validation fails.** The secret token in meetdo must be the app's _Secret Token_, not the client secret. The URL
must be public HTTPS and reach meetdo (check your reverse proxy forwards `/hooks/`).

**Webhook: validated but nothing arrives.** Chat DLP is not enabled on the account, or the chat events are not subscribed.
The card turns to _Error_ with "bad signature" if requests arrive signed with a different token.

**Bot: "Zoom refused the join".** The log includes Zoom's reason. Common causes: wrong SDK key/secret, wrong meeting number or
passcode, the SDK app belongs to a different account than the host (needs `ZOOM_OBF_TOKEN`), the webinar has not started, or
the email is not a panelist. A JWT error usually means the machine clock is off.

**Bot: joined, but only some chat arrives.** It probably joined as an attendee. Check that `ZOOM_PANELIST_EMAIL` matches the
panelist invitation (and set `ZOOM_PANELIST_TK`). The `joined` log line shows the role Zoom assigned.

**Bot: "meetdo rejected the ingest request (401)".** The ingest token is wrong or the connector was removed. Re-add the source
in meetdo to get a new token.

**Bot: "No usable browser".** Run `npx playwright install chromium`, install Chrome or Edge, or use the Docker image.

**Bot: not admitted after 2 minutes.** The webinar may not have started yet, or a waiting room is holding the bot.

**RTMS: started but nothing arrives.** Check that the chat scope is added and the account has RTMS enabled. The card shows
handshake errors from Zoom (for example an invalid signature means the client ID or secret is wrong). Remember that only
Everyone chat is delivered.

**RTMS: card says "RTMS ended".** The host stopped the app, the meeting ended, or reconnects ran out. Start the app again in
the meeting.
