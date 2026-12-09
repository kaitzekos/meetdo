# Browser extension connector

The meetdo browser extension reads the chat panel of a web meeting open in an operator's browser and sends each new message to a meetdo event. Use it for any web platform without a chat API: Zoom's web client, Google Meet, Microsoft Teams on the web, Skool, and (best effort) StreamYard and Restream studios. For any other site, you can point it at the chat by hand.

It only sees what the operator's own browser shows. If the operator can't see a message (a private message to someone else, or a chat they haven't opened), the extension can't either.

> **Permission first.** Reading a page's chat with an extension is scraping. Some platforms prohibit it in their terms (Skool does, for example), and chat participants may expect their messages to stay inside the meeting. Only use the extension where you have permission from the platform account owner or community owner, and tell participants their chat is being collected for the event.

## Install (load unpacked)

The extension is plain JavaScript with no build step. It needs Chrome, Edge or another Chromium browser, version 116 or later.

1. Get the meetdo source (clone the repository or download a release).
2. Open `chrome://extensions` (in Edge: `edge://extensions`).
3. Turn on **Developer mode**.
4. Click **Load unpacked** and choose the `apps/extension` folder.
5. Pin **meetdo chat capture** to the toolbar so its popup is one click away.

After you pull a new version, click the reload icon on the extension's card. Reload any open meeting tabs too: a tab keeps running the old copy until it reloads.

## Pair with an event

1. In meetdo, open the event's dashboard, go to **Chat sources**, and add a **Browser extension** source.
2. meetdo shows an **Ingest URL** and an **ingest token**. The token is shown only once, so keep the page open until pairing is done.
3. Open the extension popup, paste both values, and press **Pair**.
4. Chrome asks to let the extension access your meetdo server. Allow it. This is the only site the extension sends data to. It never asks for access to all sites.

The popup then shows the server and event id. **Unpair** removes the token and the server permission. Pairing with a different event clears any messages still waiting to send.

The token is stored in the browser's extension storage on this computer only (not synced). Anyone with it can post chat into the event, so treat it like a password. To revoke it, remove the source in the dashboard.

## Capture

1. Join the meeting in the browser and open its chat panel.
2. Open the popup. It shows the detected platform, for example "Google Meet detected".
3. Press **Start capture**. The toolbar icon shows **ON** for that tab.

Only messages that arrive after you press Start are sent; what's already on screen is skipped. To bring in earlier chat, use meetdo's chat log import. While capture is on:

- You can close and reopen the chat panel. When it reopens, messages that arrived while it was closed are sent if the platform still shows them.
- A reload of the meeting tab resumes capture on its own.
- Messages are sent in batches about every half second, up to 200 per request. If the server can't be reached, they wait and are retried with growing delays (1 s, 2 s, 4 s, up to 1 minute). Waiting messages survive a reload of the meeting tab and the browser stopping the extension's background worker when idle. They are lost if you reload or update the extension, or close the browser, so let the Waiting count reach 0 first.
- The popup shows how many messages were sent, how many are waiting, and the last error.

Press **Stop capture** to stop. Closing the tab stops it as well.

### Pick the chat panel (any site, or when detection fails)

If the popup says no supported chat was found, or a platform changed its page and messages stop arriving:

1. Open the chat in the page.
2. Press **Pick the chat panel**. The popup closes and a pink outline follows the pointer.
3. Hover the list of messages (the box that holds all of them, not a single message). Press **Arrow Up** to grow the outline to the surrounding element if needed. Click to choose it, or press **Esc** to cancel.

The extension then treats each child row of that element as one message. The first bold or name-like element in a row is the sender, and the rest of the row is the text. A row without a name continues the previous sender's run, like grouped messages in most chat apps. Picked panels don't resume after a reload; pick again.

On sites outside the supported list, picking works because opening the popup gives the extension one-time access to that tab. Nothing runs on other sites.

## What gets sent

Each message is posted to `POST {server}/api/events/{eventId}/ingest` with `Authorization: Bearer <token>`:

```json
{
  "messages": [
    {
      "connector": "extension",
      "platformMessageId": "teams:1765270800000",
      "senderName": "Ann Lee",
      "text": "Byron Lazine",
      "sentAt": 1765270800000
    }
  ]
}
```

- `platformMessageId` is the platform's own message id when the page exposes one (Teams, Meet, sometimes Zoom). Otherwise it's a hash of sender, text and minute, so a line that's re-rendered within the same or next minute isn't sent twice. The server also drops duplicates.
- `sentAt` is the platform's timestamp when the page has a machine-readable one (Teams, Meet), otherwise the moment the extension saw the message.
- Text is collapsed to single spaces and cut at 2000 characters. Emoji images become their emoji, and reaction counts, "Edited" labels and buttons are left out.
- System lines ("X joined", "Recording started") are skipped where the platform marks them.

## Platform notes

The selectors were written from knowledge of each platform's markup, not tested against a live meeting. Expect to adjust some of them on first use; see the next section.

| Platform | Pages | How it finds messages | Confidence |
| --- | --- | --- | --- |
| Microsoft Teams | `teams.microsoft.com`, `teams.cloud.microsoft`, `teams.live.com` | `data-tid` test attributes, message ids and ISO times | Medium |
| Google Meet | `meet.google.com/xxx-xxxx-xxx` | `aria-label`, `data-message-id`, sender and time on the message group | Low to medium: Meet's markup changes often |
| Zoom web client | `app.zoom.us`, `*.zoom.us/wc/...` | Readable BEM classes (`chat-item__sender`, `new-chat-message__text-content`) | Medium |
| Skool | `www.skool.com` | styled-components class names, `/@handle` profile links | Low |
| StreamYard | `streamyard.com/<studio>` | CSS-module class names | Low |
| Restream | `studio.restream.io`, `chat.restream.io` | `data-testid`, class names | Low; prefer meetdo's Restream connector |

- **Zoom**: Works in the browser client only, not the desktop app. Ask participants to send to Everyone; private messages show up only if they're sent to the operator.
- **Teams**: Use the meeting's chat pane. Grouped follow-up messages get their sender from the message above.
- **Meet**: Chat is in the side panel's chat tab and must be open for messages to appear.
- **Skool**: See the permission warning above.

The extension reads the main page only, not embedded frames. If a platform moves its chat into an iframe, the platform file must be updated.

## Fixing a selector

Each platform lives in its own file in `apps/extension/platforms/` with a `selectors` object at the top:

```js
const selectors = {
  // The scrolling list of chat messages in the chat panel.
  panel: ['#chat-list-content', '[aria-label="Chat Message List"]'],
  // One message.
  row: ['[id^="chat-msg-id-"]', '.new-chat-item__container'],
  // Display name of the sender.
  sender: ['.new-chat-item__author', '.chat-item__sender'],
  // The message body.
  text: ['.new-chat-message__text-content'],
  // Left out of the text: reaction counts and similar.
  drop: ['[class*="reaction"]'],
  // Rows that are not chat: system notices.
  ignore: ['[class*="system"]'],
};
```

Each list is tried in order, so put the most reliable selector first. To fix one:

1. In the meeting tab, right-click a chat message and choose **Inspect**.
2. Find the element that holds the whole list, one message, the sender name, and the message text. Prefer stable hooks: `aria-label`, `role`, `data-*` attributes (`data-tid`, `data-testid`, `data-message-id`), then readable class names. Avoid hashed classes like `css-1x2y3z` or `a8Bc9`. For generated names like `styled__MessageContent-sc-1x2y3z`, match the readable part: `[class*="MessageContent"]`.
3. Try the selector in the DevTools console, for example `document.querySelectorAll('[data-tid="chat-pane-message"]').length`.
4. Add it to the front of the right list and update the comment if its meaning changed.
5. Save a small, anonymised sample of the markup over the matching fixture in `apps/extension/test/fixtures/`, update the expected messages in `apps/extension/test/platforms.test.js`, and run `npx vitest run apps/extension`.
6. Reload the extension on `chrome://extensions` and reload the meeting tab.

To add a platform, copy one of the files, give it a new `id`, `matches(url)` and selectors, then add it to `content_scripts` in `manifest.json` (both its URL patterns and its file, before `src/capture.js`).

## Privacy

- The extension reads chat only in tabs where you started capture or picked a panel, and only while capture is on.
- It sends messages only to the meetdo server you paired with, and nowhere else. It has no analytics.
- Waiting messages are kept in the extension's session storage, which the browser clears when it closes or the extension reloads. The pairing (server URL and token) stays in local extension storage until you unpair.
