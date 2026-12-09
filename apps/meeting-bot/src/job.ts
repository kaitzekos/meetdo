import type { MeetingPlatform } from '@meetdo/shared';

/** One bot sent to one meeting. The server builds it; the worker runs it until the bot leaves. */
export interface Job {
  /** The chat source's id. One bot per source: a new job with the same id replaces the old one. */
  id: string;
  platform: MeetingPlatform;
  url: string;
  botName: string;
  /** Where chat goes: {meetdo}/api/events/{eventId}/ingest */
  ingestUrl: string;
  /** Where the bot reports its steps: {meetdo}/api/connectors/{id}/bot-status */
  statusUrl: string;
  /** The source's ingest token, for both URLs. */
  token: string;
  /** Zoom only. */
  meetingNumber?: string;
  passcode?: string;
}

export class JobError extends Error {}

/** The hosts each platform's links may point at. The server checks links too; this keeps a leaked worker secret from opening anything else. */
const HOSTS: Record<MeetingPlatform, RegExp> = {
  meet: /^meet\.google\.com$/,
  teams: /^teams\.(microsoft\.com|live\.com|cloud\.microsoft)$/,
  zoom: /^([a-z0-9-]+\.)?zoom\.us$/,
};

const str = (v: unknown, max: number) =>
  typeof v === 'string' && v.trim() && v.length <= max ? v.trim() : undefined;

function httpUrl(v: unknown): string | undefined {
  const s = str(v, 2000);
  if (!s) return undefined;
  try {
    const u = new URL(s);
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.toString() : undefined;
  } catch {
    return undefined;
  }
}

/** Checks a job from the API or the environment. Throws JobError naming every problem. */
export function parseJob(input: unknown): Job {
  const o = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>;
  const problems: string[] = [];
  const platform = o.platform as MeetingPlatform;
  if (!(platform in HOSTS)) problems.push('platform must be meet, teams or zoom');
  const url = str(o.url, 2000);
  let host = '';
  try {
    const u = new URL(url ?? '');
    host = u.protocol === 'https:' ? u.hostname.toLowerCase() : '';
  } catch {
    // reported below
  }
  if (!host || (platform in HOSTS && !HOSTS[platform].test(host)))
    problems.push('url must be an https link on the platform’s own site');
  const id = str(o.id, 100);
  if (!id || !/^[\w-]+$/.test(id)) problems.push('id is required');
  const ingestUrl = httpUrl(o.ingestUrl);
  if (!ingestUrl) problems.push('ingestUrl must be an http(s) URL');
  const statusUrl = httpUrl(o.statusUrl);
  if (!statusUrl) problems.push('statusUrl must be an http(s) URL');
  const token = str(o.token, 500);
  if (!token) problems.push('token is required');
  const meetingNumber = str(o.meetingNumber, 20);
  if (platform === 'zoom' && !/^\d{9,12}$/.test(meetingNumber ?? ''))
    problems.push('meetingNumber must be the 9-12 digit Zoom meeting ID');
  if (problems.length) throw new JobError(problems.join('; '));
  return {
    id: id!,
    platform,
    url: url!,
    botName: str(o.botName, 100) ?? 'meetdo chat reader',
    ingestUrl: ingestUrl!,
    statusUrl: statusUrl!,
    token: token!,
    ...(platform === 'zoom' && { meetingNumber, passcode: str(o.passcode, 100) ?? '' }),
  };
}
