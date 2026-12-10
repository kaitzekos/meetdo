# Microsoft Teams connector (Microsoft Graph)

The `teams-graph` connector reads the chat of one Teams meeting through
[Microsoft Graph change notifications](https://learn.microsoft.com/en-us/graph/teams-changenotifications-chatmessage).
Microsoft calls meetdo each time someone posts in the meeting chat. meetdo turns the message into plain text and
passes it to nominations, Q&A and polls.

If your organization won't grant the permission described below, use the browser extension instead. It reads the Teams chat panel
from an operator's browser and needs no Microsoft setup.

## What it needs

| Requirement | Why |
| --- | --- |
| `PUBLIC_URL` set to the server's public **https** address | Microsoft only delivers notifications to public HTTPS endpoints. Without it the connector shows "Set PUBLIC_URL to this server's public https address". |
| A Microsoft Entra app registration (tenant id, client id, client secret) | meetdo signs in as the app (client credentials, no user). |
| Microsoft Graph application permission **`Chat.Read.All`** with **admin consent** | This is the permission Microsoft documents for subscribing to `/chats/{id}/messages` and reading a chat message with application permissions. Without consent Graph answers 403. |
| The meeting chat id (`19:meeting_…@thread.v2`) | Identifies the chat to watch. |

Some notes on these requirements:

- **About `ChatMessage.Read.All`.** That name doesn't appear in Microsoft's permission tables for this endpoint.
  The documented application permissions are `Chat.Read.All` and `ChatMessage.Read.Chat`. `ChatMessage.Read.Chat`
  uses resource-specific consent (RSC), which requires installing a Teams app into the chat, and for chat
  subscriptions it only works on the Graph beta endpoint. meetdo uses v1.0, so ask for `Chat.Read.All`.
- **Licensing.** Microsoft stopped metering the Teams APIs on August 25, 2025. You don't need a billing setup or a
  `model=A`/`model=B` parameter.
- **No Microsoft review.** Microsoft used to require a separate "protected API" request (the
  `aka.ms/teamsgraph/requestaccess` form) before an app could read Teams messages with application permissions. That
  link is gone. Microsoft's [Teams export API docs](https://learn.microsoft.com/en-us/microsoftteams/export-teams-content)
  now say these protected APIs can be called once the app-only requirements are met, and that an administrator
  approves the permission. Admin consent is the only approval step.
- **Scope of `Chat.Read.All`.** It is a tenant-wide permission that can read every chat. Some organizations won't
  grant it to a third-party app. That is a policy decision, not a meetdo setting.

## Setup

1. Set `PUBLIC_URL=https://your-meetdo.example.com` and restart meetdo.
2. Register an app in the Entra admin center (**App registrations → New registration**). Single tenant is enough.
3. Under **API permissions**, add **Microsoft Graph → Application permissions → Chat.Read.All**, then **Grant admin
   consent**.
4. Under **Certificates & secrets**, create a client secret and copy its **Value**.
5. Find the meeting chat id. Any of these works:
   - Open the meeting chat in Teams on the web. The address contains `19:meeting_…@thread.v2`.
   - Take it from the meeting join link: `https://teams.microsoft.com/l/meetup-join/19%3ameeting_…%40thread.v2/…`.
     Decode `%3a` to `:` and `%40` to `@`.
   - As the organizer, run `GET /me/onlineMeetings?$filter=JoinWebUrl eq '{join link}'` in Graph Explorer and copy
     `chatInfo.threadId`.
6. In the meetdo dashboard, go to **Sources → Microsoft Teams (Graph)** and enter the tenant id, client id, client
   secret and chat id.

The card shows **Connected** once Microsoft accepts the subscription, and **Receiving** when chat messages arrive.

### Optional: encrypted rich notifications

By default meetdo gets a basic notification (only the message id) and then fetches each message from Graph. If you
paste a certificate and its private key (both PEM), meetdo subscribes with `includeResourceData: true`. Microsoft
then encrypts each message into the notification, and meetdo makes no extra Graph call per message.

- The certificate can be self-signed. The key must be RSA, 2048 to 4096 bits. For example:
  `openssl req -x509 -newkey rsa:2048 -nodes -keyout key.pem -out cert.pem -days 365 -subj "/CN=meetdo"`.
- Decryption follows Microsoft's documented scheme. The AES key in `dataKey` is unwrapped with RSA-OAEP (SHA-1). The
  HMAC-SHA256 of the encrypted bytes, keyed with that AES key, must equal `dataSignature`. The data is then decrypted
  with AES-256-CBC (PKCS7), using the first 16 bytes of the key as the IV.
- Microsoft's docs say rich notifications need the app's service principal to have `appRoleAssignmentRequired = false`.
  The alternative is to assign the *Microsoft Graph Change Tracking* service principal an app role.

## How it works

- When the connector is enabled, meetdo signs in, deletes the subscription left by its previous run (if any), and
  creates a subscription with these settings:
  - `resource`: `/chats/{chatId}/messages`
  - `changeType`: `created`
  - `notificationUrl`: `{PUBLIC_URL}/hooks/teams/{connectorId}`
  - `lifecycleNotificationUrl`: `{PUBLIC_URL}/hooks/teams/{connectorId}/lifecycle`
  - `clientState`: a random 256-bit secret, stored encrypted with the connector
- When Graph sends a `validationToken` to either URL, meetdo echoes it back as `text/plain`.
- Notifications get `202 Accepted` right away. meetdo then checks `clientState` (constant-time comparison) and drops
  notifications that don't match. It reads each message once (deduplicated by message id), strips the HTML, and skips
  system events, bot messages, deleted messages and empty messages. Sender id is `from.user.id`, sender name is
  `from.user.displayName`.
- Subscriptions are requested for 3 hours (chat message subscriptions can last up to 3 days) and renewed 15 minutes
  before they expire. If a renewal returns 404, meetdo creates a new subscription.
- Lifecycle events:
  - `reauthorizationRequired`: meetdo renews the subscription with `PATCH`, which also reauthorizes it.
  - `subscriptionRemoved`: meetdo creates a new subscription.
  - `missed`: meetdo re-reads the latest 50 messages sent since the connector started. Duplicates are dropped.
- When the connector is disabled or deleted, meetdo deletes the subscription (best effort).

## Limits and caveats

- meetdo does not validate the `validationTokens` JWTs that come with rich notifications. Authenticity rests on the
  secret `clientState`, which only meetdo and Microsoft know.
- Graph sometimes returns no display name, for example for external users. Those messages show as "Teams attendee".
  Votes are still counted per Entra user id.
- A message that Microsoft never delivers (for example, while meetdo is down for more than the 4-hour retry window)
  isn't recovered, except through the `missed` catch-up.
