import type { ReactNode } from 'react';
import { LinkRow } from '../../components/CopyButton';
import { BotSteps, MeetingLinkPreview } from './BotSteps';
import type { ConnectorView } from './hooks';

export interface ConnectorField {
  key: string;
  label: string;
  hint?: string;
  secret?: boolean;
  required?: boolean;
}

/** Something outside meetdo a source cannot work without. Shown on the picker so nobody is surprised later. */
export type ConnectorNeed = 'public-url' | 'extension' | 'bot';

export const needText: Record<ConnectorNeed, string> = {
  'public-url': 'Needs a public https address',
  extension: 'Needs the browser extension',
  bot: 'Needs the bot worker on the server',
};

export interface ConnectorKindUi {
  kind: string;
  title: string;
  /** One line on when to use it. */
  blurb: string;
  fields: ConnectorField[];
  needs?: ConnectorNeed[];
  /** Date (YYYY-MM-DD) this source last received real chat in a live test. Unset: never tested against the real platform. */
  liveTested?: string;
  /** Kept so existing sources still render, but no longer offered for new ones. */
  hidden?: boolean;
  /** Shown under the first field while it is being filled in. */
  preview?(values: Record<string, string>): ReactNode;
  /** Extra live detail on the source's card. */
  card?(c: ConnectorView): ReactNode;
  /** Words for the card's on/off button, when "Turn on" and "Turn off" would be unclear. */
  toggle?: { on: string; off: string };
  /** Setup steps shown after creation (and on the connector card). */
  setup(args: {
    connectorId: string;
    eventId: string;
    ingestToken?: string;
    origin: string;
  }): ReactNode;
}

const ingestSetup = (
  args: { eventId: string; ingestToken?: string; origin: string },
  what: string,
) => (
  <div className="flex flex-col gap-3">
    <p>{what}</p>
    <LinkRow label="Ingest URL" url={`${args.origin}/api/events/${args.eventId}/ingest`} />
    {args.ingestToken ? (
      <LinkRow
        label="Ingest token (shown once, keep it private)"
        url={args.ingestToken}
        hint="Paste it where the tool asks for a meetdo token."
      />
    ) : (
      <p className="text-sm text-ink-2">
        The token was shown once when this source was added. Remove and re-add the source to get a
        new one.
      </p>
    )}
  </div>
);

/** Connector types the dashboard can set up. Feature modules append their own entries. */
export const connectorKinds: ConnectorKindUi[] = [
  {
    kind: 'meeting-bot',
    needs: ['bot'],
    title: 'Meeting bot',
    blurb:
      'Paste a Google Meet, Teams or Zoom link. A bot joins under its own name, the host lets it in, and it reads the chat. It never talks or posts.',
    fields: [
      {
        key: 'url',
        label: 'Meeting link',
        required: true,
        hint: 'The invite link people use to join.',
      },
      {
        key: 'botName',
        label: 'Bot name (optional)',
        hint: 'What everyone sees in the participant list. Default: meetdo chat reader.',
      },
    ],
    preview: (values) => <MeetingLinkPreview url={values.url ?? ''} />,
    card: (c) => <BotSteps c={c} />,
    toggle: { on: 'Send the bot again', off: 'Make the bot leave' },
    setup: () => (
      <ol className="flex list-decimal flex-col gap-2 pl-5">
        <li>The bot is on its way. This card shows each step as it happens.</li>
        <li>
          When it reaches <strong>Waiting to be let in</strong>, admit it from the meeting’s waiting
          room or lobby, like any guest.
        </li>
        <li>
          Tell people the bot is reading the chat. It turns itself off when the meeting ends or
          someone removes it.
        </li>
        <li className="text-ink-2">
          Zoom only lets the bot into meetings on the Zoom account its keys belong to. For anyone
          else’s Zoom meeting, use Zoom RTMS.
        </li>
      </ol>
    ),
  },
  {
    kind: 'zoom-webhook',
    needs: ['public-url'],
    title: 'Zoom webhook',
    blurb:
      'Zoom sends every webinar or meeting chat message here as it happens. Best for Zoom webinars.',
    fields: [
      {
        key: 'secretToken',
        label: 'Secret token from your Zoom app',
        secret: true,
        required: true,
        hint: 'Zoom Marketplace → your app → Features → Access → Secret Token.',
      },
    ],
    setup: ({ connectorId, origin }) => (
      <ol className="flex list-decimal flex-col gap-2 pl-5">
        <li>
          In your Zoom app, open <strong>Features → Event Subscriptions</strong> and add a
          subscription.
        </li>
        <li>
          Paste this as the <strong>Event notification endpoint URL</strong>, then press{' '}
          <strong>Validate</strong>:
          <div className="mt-2">
            <LinkRow label="Endpoint URL" url={`${origin}/hooks/zoom/${connectorId}`} />
          </div>
        </li>
        <li>
          Add the events <strong>Webinar → Chat message sent</strong> and{' '}
          <strong>Meeting → Chat message sent</strong>.
        </li>
        <li>Save. This card turns to Receiving when the first chat message arrives.</li>
        <li className="text-ink-2">
          Zoom only sends chat events once in-meeting chat DLP is enabled on the account, and it
          must reach this server over public HTTPS.
        </li>
      </ol>
    ),
  },
  {
    kind: 'zoom-rtms',
    needs: ['public-url'],
    title: 'Zoom RTMS',
    blurb:
      'Zoom streams chat sent to Everyone in real time once the host starts the app in the meeting or webinar.',
    fields: [
      {
        key: 'clientId',
        label: 'Client ID',
        required: true,
        hint: 'Zoom Marketplace → your General app → App Credentials.',
      },
      { key: 'clientSecret', label: 'Client secret', secret: true, required: true },
      {
        key: 'secretToken',
        label: 'Secret token',
        secret: true,
        required: true,
        hint: 'Your app → Features → Access → Secret Token.',
      },
    ],
    setup: ({ connectorId, origin }) => (
      <ol className="flex list-decimal flex-col gap-2 pl-5">
        <li>
          In your Zoom General app, open <strong>Features → Access</strong>, turn on{' '}
          <strong>Event Subscriptions</strong> and add a subscription.
        </li>
        <li>
          Paste this as the <strong>Event notification endpoint URL</strong>, then press{' '}
          <strong>Validate</strong>:
          <div className="mt-2">
            <LinkRow label="Endpoint URL" url={`${origin}/hooks/zoom-rtms/${connectorId}`} />
          </div>
        </li>
        <li>
          Add the events <strong>RTMS started</strong> and <strong>RTMS stopped</strong> for
          meetings and webinars.
        </li>
        <li>
          Under <strong>Scopes → Add Scopes</strong>, search for <strong>RTMS</strong> and add only
          the chat scopes (for meetings <code>meeting:read:meeting_chat</code>, and the webinar
          equivalent if you use webinars). Then add the app to the host’s account.
        </li>
        <li>
          In the meeting or webinar, the host starts the app (or turns on auto-start). This card
          turns to Receiving when the first message arrives.
        </li>
        <li className="text-ink-2">
          RTMS only delivers chat sent to Everyone, not to Hosts and panelists or private chat, and
          it is best effort: messages sent during a reconnect are lost. It needs Realtime Media
          Streams enabled on the Zoom account (developer credits) and host approval each session.
          Restarting meetdo mid-meeting stops the stream until the host restarts the app.
        </li>
      </ol>
    ),
  },
  {
    kind: 'extension',
    needs: ['extension'],
    title: 'Browser extension',
    blurb:
      'Reads the chat panel in Zoom on the web, Google Meet, Microsoft Teams or Skool from an operator’s browser.',
    fields: [],
    setup: (args) =>
      ingestSetup(
        args,
        'Install the meetdo extension, open it on the meeting tab, and pair it with these details.',
      ),
  },
  {
    kind: 'zoom-bot',
    needs: ['bot'],
    hidden: true,
    title: 'Zoom panelist bot',
    blurb:
      'A bot joins the webinar as a panelist and forwards the chat. Use it when the webhook is not available.',
    fields: [],
    setup: (args) =>
      ingestSetup(args, 'Give these to the meetdo Zoom bot (docker compose profile zoom-bot).'),
  },
  {
    kind: 'youtube',
    title: 'YouTube Live',
    blurb:
      'Reads the live chat of a YouTube stream with your own API key. Works for any public stream.',
    fields: [
      {
        key: 'videoId',
        label: 'Live video link or ID',
        required: true,
        hint: 'The watch, youtu.be or /live/ link of the stream.',
      },
      {
        key: 'apiKey',
        label: 'YouTube Data API key',
        secret: true,
        hint: 'Google Cloud Console → APIs & Services → Credentials. Needed unless you add an OAuth token below.',
      },
      {
        key: 'oauthToken',
        label: 'OAuth access token (optional)',
        secret: true,
        hint: 'Only for private or members-only chats. Google tokens expire after about an hour.',
      },
      {
        key: 'pollSeconds',
        label: 'Seconds between checks (optional, default 5)',
        hint: 'Raise it for long streams so the daily quota lasts.',
      },
    ],
    setup: () => (
      <ol className="flex list-decimal flex-col gap-2 pl-5">
        <li>
          In{' '}
          <a
            className="font-bold underline"
            href="https://console.cloud.google.com/apis/library/youtube.googleapis.com"
            target="_blank"
            rel="noreferrer"
          >
            Google Cloud Console
          </a>
          , pick or create a project and enable <strong>YouTube Data API v3</strong>.
        </li>
        <li>
          Open <strong>APIs & Services → Credentials → Create credentials → API key</strong>.
          Restrict it to YouTube Data API v3 and paste it here.
        </li>
        <li>
          Paste the stream link. If the stream is scheduled but not live yet, this card waits and
          checks every minute.
        </li>
        <li className="text-ink-2">
          Quota: each check costs 5 of the default 10,000 daily units, so checking every 5 s uses
          about 3,600 units an hour. The quota resets at midnight Pacific time. Ask Google for more
          quota, or raise the seconds between checks, for long events.
        </li>
      </ol>
    ),
  },
  {
    kind: 'twitch',
    title: 'Twitch',
    blurb:
      'Reads a Twitch channel’s chat live through Twitch EventSub. Needs a Twitch app and a user token.',
    fields: [
      {
        key: 'broadcasterLogin',
        label: 'Channel name',
        required: true,
        hint: 'The name in twitch.tv/<name>.',
      },
      { key: 'clientId', label: 'Client ID of your Twitch app', required: true },
      {
        key: 'userAccessToken',
        label: 'User access token',
        secret: true,
        required: true,
        hint: 'Must include the user:read:chat scope. Chat is read as this user.',
      },
    ],
    setup: () => (
      <ol className="flex list-decimal flex-col gap-2 pl-5">
        <li>
          Register an app at{' '}
          <a
            className="font-bold underline"
            href="https://dev.twitch.tv/console/apps"
            target="_blank"
            rel="noreferrer"
          >
            dev.twitch.tv/console/apps
          </a>{' '}
          and copy its <strong>Client ID</strong>.
        </li>
        <li>
          Get a <strong>user access token</strong> with the <code>user:read:chat</code> scope for
          the account meetdo should read as (your own, or a bot account). The Twitch CLI does it
          with <code>twitch token -u -s user:read:chat</code>.
        </li>
        <li>
          Paste the channel name, Client ID and token. This card turns to Connected once Twitch
          accepts the subscription.
        </li>
        <li className="text-ink-2">
          User tokens expire. When this card says the token was rejected, generate a new one and
          paste it in. Twitch allows three chat connections per token.
        </li>
      </ol>
    ),
  },
  {
    kind: 'discord',
    title: 'Discord channel',
    blurb:
      'A bot reads one text channel of your Discord server. Good for community calls and stage events.',
    fields: [
      {
        key: 'botToken',
        label: 'Bot token',
        secret: true,
        required: true,
        hint: 'Developer Portal → your app → Bot → Reset Token.',
      },
      {
        key: 'channelId',
        label: 'Channel ID',
        required: true,
        hint: 'Turn on Developer Mode, then right-click the channel → Copy Channel ID.',
      },
    ],
    setup: () => (
      <ol className="flex list-decimal flex-col gap-2 pl-5">
        <li>
          Create an application at{' '}
          <a
            className="font-bold underline"
            href="https://discord.com/developers/applications"
            target="_blank"
            rel="noreferrer"
          >
            discord.com/developers/applications
          </a>
          , open <strong>Bot</strong> and copy the token.
        </li>
        <li>
          On the same page turn on <strong>Message Content Intent</strong> under Privileged Gateway
          Intents. Without it Discord sends empty messages.
        </li>
        <li>
          Invite the bot: <strong>OAuth2 → URL Generator</strong>, scope <code>bot</code>,
          permissions <strong>View Channels</strong> and <strong>Read Message History</strong>. Open
          the link and pick your server.
        </li>
        <li>
          Paste the token and the channel ID. Messages from other channels and from bots are
          ignored.
        </li>
      </ol>
    ),
  },
  {
    kind: 'restream',
    title: 'Restream',
    blurb:
      'One connection for every chat Restream collects: YouTube, Twitch, Facebook, LinkedIn, X, Kick and more.',
    fields: [
      {
        key: 'accessToken',
        label: 'Access token',
        secret: true,
        hint: 'Lasts one hour. Add the refresh token and app details below so meetdo can renew it. You need the access token, the refresh token, or both.',
      },
      { key: 'refreshToken', label: 'Refresh token', secret: true },
      { key: 'clientId', label: 'Client ID of your Restream app' },
      { key: 'clientSecret', label: 'Client secret of your Restream app', secret: true },
    ],
    setup: () => (
      <ol className="flex list-decimal flex-col gap-2 pl-5">
        <li>
          Create an app at{' '}
          <a
            className="font-bold underline"
            href="https://developers.restream.io"
            target="_blank"
            rel="noreferrer"
          >
            developers.restream.io
          </a>{' '}
          with the <code>chat.read</code> scope and note the Client ID, Client secret and redirect
          URI.
        </li>
        <li>
          Sign in once through Restream’s OAuth page and exchange the code for tokens (see{' '}
          <code>docs/connectors/restream.md</code> for the two commands).
        </li>
        <li>
          Paste the access token, refresh token, Client ID and Client secret. meetdo renews the
          token on its own and stores the new pair.
        </li>
        <li className="text-ink-2">
          Each refresh replaces the old refresh token, so do not use the same refresh token in two
          places. Restream reports per-platform problems (for example an ended YouTube chat) on this
          card.
        </li>
      </ol>
    ),
  },
  {
    kind: 'teams-graph',
    needs: ['public-url'],
    title: 'Microsoft Teams (Graph)',
    blurb:
      'Microsoft Graph sends each Teams meeting chat message here. Needs a Microsoft Entra app with admin consent.',
    fields: [
      {
        key: 'tenantId',
        label: 'Directory (tenant) id',
        required: true,
        hint: 'Entra admin center → App registrations → your app → Overview.',
      },
      { key: 'clientId', label: 'Application (client) id', required: true },
      {
        key: 'clientSecret',
        label: 'Client secret value',
        secret: true,
        required: true,
        hint: 'Certificates & secrets → New client secret. Copy the Value, not the Secret ID.',
      },
      {
        key: 'chatId',
        label: 'Meeting chat id',
        required: true,
        hint: 'Looks like 19:meeting_…@thread.v2. See the steps below.',
      },
      {
        key: 'certificatePem',
        label: 'Encryption certificate (optional, PEM)',
        hint: 'With the key below, messages arrive encrypted in the notification instead of being fetched one by one.',
      },
      { key: 'privateKeyPem', label: 'Certificate private key (optional, PEM)', secret: true },
    ],
    setup: ({ connectorId, origin }) => (
      <ol className="flex list-decimal flex-col gap-2 pl-5">
        <li>
          The server needs <strong>PUBLIC_URL</strong> set to its public https address. meetdo
          registers this webhook with Microsoft by itself:
          <div className="mt-2">
            <LinkRow
              label="Webhook URL"
              url={`${origin}/hooks/teams/${connectorId}`}
              hint="If this is not the PUBLIC_URL address, Microsoft cannot reach it."
            />
          </div>
        </li>
        <li>
          In the Entra admin center, register an app, add the Microsoft Graph{' '}
          <strong>application</strong> permission <strong>Chat.Read.All</strong> and press{' '}
          <strong>Grant admin consent</strong>.
        </li>
        <li>
          Reading chats with application permissions is a Teams protected API: request access from
          Microsoft at{' '}
          <a
            className="underline"
            href="https://aka.ms/teamsgraph/requestaccess"
            target="_blank"
            rel="noreferrer"
          >
            aka.ms/teamsgraph/requestaccess
          </a>{' '}
          and wait for approval before the event.
        </li>
        <li>
          Find the meeting chat id: open the meeting in Teams on the web, open its chat, and copy
          the part of the address that starts with <code>19:meeting_</code> and ends with{' '}
          <code>@thread.v2</code> (decode <code>%3a</code> to <code>:</code> and <code>%40</code> to{' '}
          <code>@</code>). The meeting join link contains the same id. The organizer can also run{' '}
          <code>GET /me/onlineMeetings?$filter=JoinWebUrl eq '&#123;join link&#125;'</code> in Graph
          Explorer and copy <code>chatInfo.threadId</code>.
        </li>
        <li>
          Save. This card shows Connected once Microsoft accepts the subscription, and Receiving
          when the first chat message arrives.
        </li>
      </ol>
    ),
  },
  {
    kind: 'facebook',
    title: 'Facebook Live',
    blurb: 'Reads comments on a live video on your Facebook Page as they are posted.',
    fields: [
      {
        key: 'pageAccessToken',
        label: 'Page access token',
        secret: true,
        required: true,
        hint: 'A long-lived Page token with pages_read_engagement and pages_read_user_content.',
      },
      {
        key: 'liveVideoId',
        label: 'Live video id',
        required: true,
        hint: 'The id of the live video object, not the post id. See the steps below.',
      },
    ],
    setup: () => (
      <ol className="flex list-decimal flex-col gap-2 pl-5">
        <li>
          Create a Meta app, add the permissions <strong>pages_read_engagement</strong> and{' '}
          <strong>pages_read_user_content</strong>, and get a long-lived <strong>Page</strong>{' '}
          access token for the Page that goes live. Without App Review this only works for people
          with a role on the app.
        </li>
        <li>
          Find the live video id: once the live video is created (it can be scheduled), open Graph
          API Explorer with the Page token and run{' '}
          <code>GET /&#123;page-id&#125;/live_videos?fields=id,title,status</code>. Copy the{' '}
          <code>id</code> of your broadcast.
        </li>
        <li>
          Paste the token and id here and save. meetdo streams new comments and falls back to
          polling if streaming is not available.
        </li>
        <li className="text-ink-2">
          If the card says the token was rejected, generate a fresh Page token and update this
          source.
        </li>
      </ol>
    ),
  },
];

const ORDER = [
  'meeting-bot',
  'zoom-rtms',
  'zoom-webhook',
  'extension',
  'teams-graph',
  'youtube',
  'discord',
  'twitch',
  'restream',
  'facebook',
];
/** Sources offered for new connections, priority platforms first. */
export const offeredKinds = () =>
  connectorKinds
    .filter((k) => !k.hidden)
    .sort((a, b) => (ORDER.indexOf(a.kind) + 1 || 99) - (ORDER.indexOf(b.kind) + 1 || 99));

export const kindTitle = (kind: string) =>
  connectorKinds.find((k) => k.kind === kind)?.title ?? kind;
