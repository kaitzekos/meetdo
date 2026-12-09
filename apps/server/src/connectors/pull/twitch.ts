import type { NormalizedChatMessage } from '@meetdo/shared';
import {
  backoffMs,
  CHECK_TIMEOUT_MS,
  drop,
  errText,
  fit,
  parseJson,
  secs,
  str,
  type CheckResult,
  type Deps,
  type DriverHandle,
  type Sink,
  type SocketLike,
} from './common';

/** Twitch chat via EventSub over WebSocket, subscribed to channel.chat.message v1. */
export interface TwitchConfig {
  clientId?: string;
  /** User access token with the user:read:chat scope; chat is read as this user. */
  userAccessToken?: string;
  broadcasterLogin?: string;
  broadcasterId?: string;
  /** Optional check: the token must belong to this user ID. */
  botUserId?: string;
}

export const TWITCH_WS_URL = 'wss://eventsub.wss.twitch.tv/ws?keepalive_timeout_seconds=30';
const HELIX = 'https://api.twitch.tv/helix';
const VALIDATE_URL = 'https://id.twitch.tv/oauth2/validate';
const REVALIDATE_MS = 60 * 60_000;
const BAD_TOKEN =
  'Twitch rejected the user access token (expired or revoked). Generate a new one with the user:read:chat scope and paste it here.';

interface TwitchFrame {
  metadata?: { message_type?: string; message_timestamp?: string; subscription_type?: string };
  payload?: {
    session?: {
      id?: string;
      keepalive_timeout_seconds?: number | null;
      reconnect_url?: string | null;
    };
    subscription?: { status?: string; type?: string };
    event?: {
      message_id?: string;
      chatter_user_id?: string;
      chatter_user_login?: string;
      chatter_user_name?: string;
      message?: { text?: string };
    };
  };
}

/** Maps an EventSub channel.chat.message notification. The event has no timestamp, so the frame's is used. */
export function mapTwitchNotification(
  frame: TwitchFrame,
  now: number,
): NormalizedChatMessage | null {
  if (
    frame.metadata?.message_type !== 'notification' ||
    frame.metadata.subscription_type !== 'channel.chat.message'
  )
    return null;
  const e = frame.payload?.event;
  const text = str(e?.message?.text);
  if (!e || !text) return null;
  const ts = frame.metadata.message_timestamp ? Date.parse(frame.metadata.message_timestamp) : NaN;
  return fit({
    connector: 'twitch',
    platformMessageId: str(e.message_id),
    senderId: str(e.chatter_user_id),
    senderName: str(e.chatter_user_name) ?? str(e.chatter_user_login) ?? 'Twitch viewer',
    text,
    sentAt: Number.isFinite(ts) ? ts : now,
  });
}

export function revocationDetail(status: string | undefined): string {
  if (status === 'authorization_revoked')
    return 'Twitch access was revoked for this token. Generate a new user access token and paste it here.';
  if (status === 'user_removed') return 'The Twitch user for this connector no longer exists.';
  if (status === 'version_removed')
    return 'Twitch retired the chat subscription version meetdo uses. Update meetdo.';
  return `Twitch ended the chat subscription (${status ?? 'unknown reason'}).`;
}

class Fatal extends Error {}

const twitchHeaders = (cfg: TwitchConfig) => ({
  'Client-Id': str(cfg.clientId)!,
  Authorization: `Bearer ${str(cfg.userAccessToken)}`,
  'Content-Type': 'application/json',
});

/** Checks the token's client, scope and user. Throws Fatal for problems the operator must fix. */
async function validateTwitchToken(
  cfg: TwitchConfig,
  deps: Deps,
  signal?: AbortSignal,
): Promise<string> {
  const clientId = str(cfg.clientId);
  const res = await deps.fetch(VALIDATE_URL, {
    headers: { Authorization: `OAuth ${str(cfg.userAccessToken)}` },
    signal,
  });
  if (res.status === 401) throw new Fatal(BAD_TOKEN);
  if (!res.ok) throw new Error(`token check failed (HTTP ${res.status})`);
  const v = (await res.json()) as { client_id?: string; user_id?: string; scopes?: string[] };
  if (clientId && v.client_id && v.client_id !== clientId)
    throw new Fatal(
      'This Twitch token was made for a different Client ID. Use the Client ID of the app that issued it.',
    );
  if (!v.scopes?.includes('user:read:chat'))
    throw new Fatal(
      'The Twitch token is missing the user:read:chat scope. Generate a new one that includes it.',
    );
  if (cfg.botUserId && str(cfg.botUserId) !== v.user_id)
    throw new Fatal(
      'The Twitch token belongs to a different user than the bot user ID. Clear the bot user ID or use that user’s token.',
    );
  return v.user_id!;
}

async function resolveTwitchIds(cfg: TwitchConfig, deps: Deps, signal?: AbortSignal) {
  const login = str(cfg.broadcasterLogin)?.replace(/^@/, '').toLowerCase();
  const user = await validateTwitchToken(cfg, deps, signal);
  let broadcaster = str(cfg.broadcasterId);
  let channel = login ?? broadcaster!;
  if (!broadcaster) {
    const res = await deps.fetch(`${HELIX}/users?login=${encodeURIComponent(login!)}`, {
      headers: twitchHeaders(cfg),
      signal,
    });
    if (res.status === 401) throw new Fatal(BAD_TOKEN);
    if (!res.ok) throw new Error(`channel lookup failed (HTTP ${res.status})`);
    const found = ((await res.json()) as { data?: { id?: string; login?: string }[] }).data?.[0];
    if (!found?.id) throw new Fatal(`No Twitch channel named "${login}". Check the channel name.`);
    broadcaster = found.id;
    channel = found.login ?? channel;
  }
  return { user, broadcaster, channel };
}

function twitchConfigProblem(cfg: TwitchConfig): string | undefined {
  if (!str(cfg.clientId) || !str(cfg.userAccessToken))
    return 'Add the Twitch Client ID and a user access token.';
  if (!str(cfg.broadcasterLogin) && !str(cfg.broadcasterId))
    return 'Add the Twitch channel name (or broadcaster ID) to read.';
  return undefined;
}

/** Validates the token and finds the channel, without subscribing. */
export async function checkTwitch(cfg: TwitchConfig, deps: Deps): Promise<CheckResult> {
  const problem = twitchConfigProblem(cfg);
  if (problem) return { ok: false, detail: problem };
  try {
    const ids = await resolveTwitchIds(cfg, deps, AbortSignal.timeout(CHECK_TIMEOUT_MS));
    return { ok: true, detail: `The token works and can read chat for ${ids.channel}.` };
  } catch (err) {
    return {
      ok: false,
      detail: err instanceof Fatal ? err.message : `Can't reach Twitch (${errText(err)}).`,
    };
  }
}

export function runTwitch(cfg: TwitchConfig, sink: Sink, deps: Deps): DriverHandle {
  let stopped = false;
  let active: SocketLike | null = null;
  const sockets = new Set<SocketLike>();
  const timers = new Set<ReturnType<typeof setTimeout>>();
  let attempt = 0;
  let ids: { user: string; broadcaster: string; channel: string } | null = null;

  const later = (ms: number, fn: () => void) => {
    const t = setTimeout(() => {
      timers.delete(t);
      fn();
    }, ms);
    timers.add(t);
    return t;
  };
  const close = (sock: SocketLike | null) => {
    if (!sock) return;
    sockets.delete(sock);
    if (active === sock) active = null;
    drop(sock);
  };
  const stop = () => {
    stopped = true;
    for (const t of timers) clearTimeout(t);
    timers.clear();
    clearInterval(revalidate);
    for (const s of [...sockets]) close(s);
  };
  const fail = (detail: string) => {
    if (stopped) return;
    stop();
    sink.status('error', detail);
  };
  const retry = (why: string) => {
    if (stopped) return;
    for (const s of [...sockets]) close(s);
    const ms = backoffMs(attempt++, deps.random);
    sink.status('error', `${why}; reconnecting in ${secs(ms)}.`);
    later(ms, () => void connect());
  };

  const headers = () => twitchHeaders(cfg);

  const validate = () => validateTwitchToken(cfg, deps);
  const resolveIds = () => resolveTwitchIds(cfg, deps);

  async function subscribe(sessionId: string) {
    const res = await deps.fetch(`${HELIX}/eventsub/subscriptions`, {
      method: 'POST',
      headers: headers(),
      body: JSON.stringify({
        type: 'channel.chat.message',
        version: '1',
        condition: { broadcaster_user_id: ids!.broadcaster, user_id: ids!.user },
        transport: { method: 'websocket', session_id: sessionId },
      }),
    });
    if (stopped) return;
    if (res.ok || res.status === 409) {
      attempt = 0;
      sink.status('connected', `Listening to Twitch chat for ${ids!.channel}.`);
      return;
    }
    const message =
      str(((await res.json().catch(() => ({}))) as { message?: string }).message) ??
      `HTTP ${res.status}`;
    if (res.status === 401) return fail(BAD_TOKEN);
    if (res.status === 403)
      return fail(
        `Twitch refused to share this chat: ${message}. Check the token's user:read:chat scope.`,
      );
    retry(
      res.status === 429
        ? 'Twitch says this token has too many chat connections'
        : `Twitch subscription failed (${message})`,
    );
  }

  function open(url: string, isReconnect: boolean) {
    const sock = new deps.WebSocket(url);
    sockets.add(sock);
    if (!isReconnect) active = sock;
    let keepaliveSec = 30;
    let watchdog: ReturnType<typeof setTimeout> | undefined;
    const arm = () => {
      if (watchdog) {
        clearTimeout(watchdog);
        timers.delete(watchdog);
      }
      watchdog = later((keepaliveSec + 5) * 1000, () => {
        if (sock === active) retry('Twitch went silent (no keepalive)');
        else close(sock);
      });
    };
    arm();
    sock.onmessage = (ev) => {
      const frame = parseJson(ev.data) as TwitchFrame | null;
      if (!frame) return;
      arm();
      switch (frame.metadata?.message_type) {
        case 'session_welcome': {
          keepaliveSec = frame.payload?.session?.keepalive_timeout_seconds ?? keepaliveSec;
          arm();
          if (isReconnect) {
            // Subscriptions carry over; retire the old socket only now so no event is lost.
            const old = active;
            active = sock;
            if (old && old !== sock) close(old);
          } else {
            const sessionId = frame.payload?.session?.id;
            if (sessionId)
              subscribe(sessionId).catch((err) =>
                retry(`Twitch subscription failed (${errText(err)})`),
              );
          }
          break;
        }
        case 'session_reconnect': {
          const next = str(frame.payload?.session?.reconnect_url);
          if (next) open(next, true);
          break;
        }
        case 'notification': {
          const msg = mapTwitchNotification(frame, Date.now());
          if (msg) sink.messages([msg]);
          break;
        }
        case 'revocation':
          fail(revocationDetail(frame.payload?.subscription?.status));
          break;
      }
    };
    sock.onclose = (ev) => {
      if (sock !== active) return close(sock);
      retry(`Twitch connection closed (code ${ev.code})`);
    };
  }

  async function connect() {
    if (stopped) return;
    try {
      ids ??= await resolveIds();
    } catch (err) {
      return err instanceof Fatal
        ? fail(err.message)
        : retry(`Can't reach Twitch (${errText(err)})`);
    }
    if (!stopped) open(TWITCH_WS_URL, false);
  }

  // Twitch asks apps to re-check tokens hourly; this also turns expiry into a clear status.
  const revalidate = setInterval(() => {
    validate().catch((err) => {
      if (err instanceof Fatal) fail(err.message);
    });
  }, REVALIDATE_MS);

  const problem = twitchConfigProblem(cfg);
  if (problem) fail(problem);
  else void connect();
  return { stop };
}
