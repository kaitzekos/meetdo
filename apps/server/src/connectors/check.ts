import { publicUrlProblem } from '@meetdo/shared';
import type { CheckResult } from './pull/common';
import type { ConnectorRow } from './service';

const ago = (ms: number) =>
  ms < 90_000 ? `${Math.max(1, Math.round(ms / 1000))} s` : `${Math.round(ms / 60_000)} min`;

/**
 * Zoom pushes to us, so nothing can be called to test it. What can be checked: the secret is there, the address
 * Zoom is given can be reached from the internet, and whether Zoom has been in touch yet.
 */
export function checkZoomPush(
  kind: 'zoom-webhook' | 'zoom-rtms',
  config: Record<string, unknown>,
  address: string | null,
  row: ConnectorRow | null,
  now: number,
): CheckResult {
  const has = (k: string) => typeof config[k] === 'string' && (config[k] as string).trim() !== '';
  if (!has('secretToken'))
    return {
      ok: false,
      detail: 'Add the secret token from your Zoom app (Features → Access → Secret Token).',
    };
  if (kind === 'zoom-rtms' && (!has('clientId') || !has('clientSecret')))
    return { ok: false, detail: 'Add the Client ID and Client secret of your Zoom app.' };
  const problem = publicUrlProblem(address);
  if (problem) return { ok: false, detail: problem };
  if (row?.lastMessageAt)
    return {
      ok: true,
      detail: `Receiving chat from Zoom. Last message ${ago(now - row.lastMessageAt)} ago.`,
    };
  if (row?.status === 'connected')
    return { ok: true, detail: row.statusDetail ?? 'Zoom validated this endpoint.' };
  return {
    ok: null,
    detail: row
      ? 'The address can be reached from the internet, but Zoom has not contacted it yet. Paste the endpoint URL in your Zoom app and press Validate.'
      : 'The address can be reached from the internet. Add the source, then paste its endpoint URL in your Zoom app and press Validate.',
  };
}

const WAITING: Record<string, string> = {
  extension:
    'Open the meetdo extension on the meeting tab, pair it with the ingest URL and token, and open the meeting chat.',
  'zoom-bot': 'Start the Zoom bot with this event ID and ingest token.',
};

/** Push sources (extension, bots, scripts) can only be judged by what has arrived. */
export function checkPush(row: ConnectorRow | null, now: number): CheckResult {
  if (!row)
    return {
      ok: null,
      detail:
        'Nothing to test yet: this source receives chat once it is added and the sender is set up.',
    };
  if (row.lastMessageAt)
    return {
      ok: true,
      detail: `Receiving chat. Last message ${ago(now - row.lastMessageAt)} ago.`,
    };
  return {
    ok: null,
    detail: `Nothing received yet. ${WAITING[row.kind] ?? 'Send chat to the ingest URL with the ingest token.'}`,
  };
}
