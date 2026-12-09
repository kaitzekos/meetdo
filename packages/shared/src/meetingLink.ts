/** A meeting the meetdo bot can join. */
export type MeetingPlatform = 'meet' | 'teams' | 'zoom';

export interface MeetingLink {
  platform: MeetingPlatform;
  /** The link the bot opens. */
  url: string;
  /** Zoom only: the meeting number and passcode the Meeting SDK needs. */
  meetingNumber?: string;
  passcode?: string;
}

export const meetingPlatformName: Record<MeetingPlatform, string> = {
  meet: 'Google Meet',
  teams: 'Microsoft Teams',
  zoom: 'Zoom',
};

const TEAMS_HOSTS = new Set(['teams.microsoft.com', 'teams.live.com', 'teams.cloud.microsoft']);

/**
 * Works out which platform a pasted meeting link belongs to, or null when the bot cannot join it.
 * Only https links on the platforms' own hosts are accepted, so the bot never opens anything else.
 */
export function parseMeetingLink(input: string): MeetingLink | null {
  const raw = input.trim();
  if (!raw) return null;
  let u: URL;
  try {
    u = new URL(/^[a-z][a-z0-9+.-]*:/i.test(raw) ? raw : `https://${raw}`);
  } catch {
    return null;
  }
  if (u.protocol !== 'https:' || u.username || u.password) return null;
  const host = u.hostname.toLowerCase();

  if (host === 'meet.google.com') {
    const code = /^\/([a-z]{3,4}-[a-z]{4}-[a-z]{3,4})\/?$/.exec(u.pathname)?.[1];
    return code ? { platform: 'meet', url: `https://meet.google.com/${code}` } : null;
  }

  if (TEAMS_HOSTS.has(host)) {
    const ok = /^\/(l\/meetup-join\/|meet\/\d+|v2\/\?meetingjoin)/.test(u.pathname + u.search);
    return ok ? { platform: 'teams', url: u.toString() } : null;
  }

  if (host === 'zoom.us' || host.endsWith('.zoom.us')) {
    const meetingNumber = /^\/(?:j|w|wc(?:\/join)?|s)\/(\d{9,12})(?:\/|$)/.exec(u.pathname)?.[1];
    if (!meetingNumber) return null;
    const passcode = u.searchParams.get('pwd') ?? undefined;
    return { platform: 'zoom', url: u.toString(), meetingNumber, ...(passcode && { passcode }) };
  }

  return null;
}
