# Zoom chat connectors

meetdo can read Zoom meeting and webinar chat in three ways. All three end up in the same place: each chat message becomes a
normalized message that nominations, polls and Q&A can use. Pick one per event (running two at once is harmless but counts
the same message once per route, under different connector names).

|                      | Webhook (`zoom-webhook`)                                                                                  | RTMS (`zoom-rtms`)                                                                                             | Meeting bot (`meeting-bot`)                                                               |
| -------------------- | --------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| How it works         | Zoom posts each chat message to meetdo                                                                    | meetdo opens a Realtime Media Streams connection and subscribes to chat                                        | A browser joins as a named participant with the Meeting SDK and forwards the chat it sees |
| Chat it sees         | In-meeting and in-webinar chat covered by Zoom's chat events                                              | Everyone only                                                                                                  | What a participant sees                                                                   |
| Zoom requirements    | Marketplace app with event subscriptions; **Zoom Support must enable in-meeting chat DLP** on the account | General app with RTMS scopes; **Developer Pack credits**; the host starts the app each session (or auto-start) | Meeting SDK app **in the meeting host's own account**. Meetings only, not webinars        |
| meetdo requirements  | Public HTTPS URL                                                                                          | Public HTTPS URL; meetdo must stay up for the session                                                          | The bot worker running somewhere that can reach meetdo                                    |
| Reliability          | Depends on Zoom delivering events; there are reports of delays and gaps                                   | Best effort: chat sent while the stream reconnects is lost                                                     | Good while the browser stays in the meeting                                               |
| Shows in the meeting | No                                                                                                        | Zoom shows that an app is accessing the meeting                                                                | Yes, as a participant named "meetdo chat reader" (you choose the name)                    |

Rough guidance: use the **webhook** if your account already has chat DLP enabled. Use **RTMS** for meetings and webinars on
other people's accounts. Use the **meeting bot** for meetings on your own account when neither of the others is available.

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

## 2. Meeting bot (meetings on your own account)

The [meeting bot](meeting-bot.md) also handles Google Meet and Teams. For Zoom it loads the Zoom Meeting SDK for web in its
browser and joins as a participant. Zoom only lets an SDK app join meetings on the account the app belongs to; other
accounts need Zoom's app review and a token from someone in the meeting, which meetdo does not do. For anyone else's
meetings, use RTMS.

1. In the [Zoom App Marketplace](https://marketplace.zoom.us), on the meeting host's account, create a **General app** and turn
   on the **Meeting SDK** feature. Copy its **Client ID** and **Client secret** (the SDK key and secret).
2. Set them on the bot worker as `ZOOM_SDK_KEY` and `ZOOM_SDK_SECRET`.
3. In meetdo, add a **Meeting bot** source and paste the Zoom invite link (`https://…zoom.us/j/<meeting id>?pwd=…`). The link
   carries the meeting ID and passcode.
4. Admit the bot from the waiting room if the meeting has one.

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

**Meeting bot: "Zoom refused the join".** The card shows Zoom's reason. Common causes: wrong SDK key or secret, a link
without its passcode, the SDK app belongs to a different account than the host, or the meeting has not started. A JWT
error usually means the worker's clock is off. More in the [meeting bot guide](meeting-bot.md#troubleshooting).

**RTMS: started but nothing arrives.** Check that the chat scope is added and the account has RTMS enabled. The card shows
handshake errors from Zoom (for example an invalid signature means the client ID or secret is wrong). Remember that only
Everyone chat is delivered.

**RTMS: card says "RTMS ended".** The host stopped the app, the meeting ended, or reconnects ran out. Start the app again in
the meeting.
