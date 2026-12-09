import type { ReactNode } from 'react';
import { LinkRow } from '../../components/CopyButton';

export interface ConnectorField {
  key: string;
  label: string;
  hint?: string;
  secret?: boolean;
  required?: boolean;
}

export interface ConnectorKindUi {
  kind: string;
  title: string;
  /** One line on when to use it. */
  blurb: string;
  fields: ConnectorField[];
  /** Setup steps shown after creation (and on the connector card). */
  setup(args: { connectorId: string; eventId: string; ingestToken?: string; origin: string }): ReactNode;
}

const ingestSetup = (args: { eventId: string; ingestToken?: string; origin: string }, what: string) => (
  <div className="flex flex-col gap-3">
    <p>{what}</p>
    <LinkRow label="Ingest URL" url={`${args.origin}/api/events/${args.eventId}/ingest`} />
    {args.ingestToken ? (
      <LinkRow label="Ingest token (shown once, keep it private)" url={args.ingestToken} hint="Paste it where the tool asks for a meetdo token." />
    ) : (
      <p className="text-sm text-ink-2">The token was shown once when this source was added. Remove and re-add the source to get a new one.</p>
    )}
  </div>
);

/** Connector types the dashboard can set up. Feature modules append their own entries. */
export const connectorKinds: ConnectorKindUi[] = [
  {
    kind: 'zoom-webhook',
    title: 'Zoom webhook',
    blurb: 'Zoom sends every webinar or meeting chat message here as it happens. Best for Zoom webinars.',
    fields: [{ key: 'secretToken', label: 'Secret token from your Zoom app', secret: true, required: true, hint: 'Zoom Marketplace → your app → Features → Access → Secret Token.' }],
    setup: ({ connectorId, origin }) => (
      <ol className="flex list-decimal flex-col gap-2 pl-5">
        <li>
          In your Zoom app, open <strong>Features → Event Subscriptions</strong> and add a subscription.
        </li>
        <li>
          Paste this as the <strong>Event notification endpoint URL</strong>, then press <strong>Validate</strong>:
          <div className="mt-2">
            <LinkRow label="Endpoint URL" url={`${origin}/hooks/zoom/${connectorId}`} />
          </div>
        </li>
        <li>
          Add the events <strong>Webinar → Chat message sent</strong> and <strong>Meeting → Chat message sent</strong>.
        </li>
        <li>Save. This card turns to Receiving when the first chat message arrives.</li>
        <li className="text-ink-2">
          Zoom only sends chat events once in-meeting chat DLP is enabled on the account, and it must reach this server over public HTTPS.
        </li>
      </ol>
    ),
  },
  {
    kind: 'extension',
    title: 'Browser extension',
    blurb: 'Reads the chat panel in Zoom on the web, Google Meet, Microsoft Teams or Skool from an operator’s browser.',
    fields: [],
    setup: (args) => ingestSetup(args, 'Install the meetdo extension, open it on the meeting tab, and pair it with these details.'),
  },
  {
    kind: 'zoom-bot',
    title: 'Zoom panelist bot',
    blurb: 'A bot joins the webinar as a panelist and forwards the chat. Use it when the webhook is not available.',
    fields: [],
    setup: (args) => ingestSetup(args, 'Give these to the meetdo Zoom bot (docker compose profile zoom-bot).'),
  },
];

export const kindTitle = (kind: string) => connectorKinds.find((k) => k.kind === kind)?.title ?? kind;
