import type { NormalizedChatMessage } from '@meetdo/shared';
import { backoffMs, drop, errText, fit, parseJson, secs, str, type Deps, type DriverHandle, type Sink, type SocketLike } from './common';

/**
 * Restream's read-only chat WebSocket, which merges the chats of every channel the Restream account streams to.
 * Access tokens last 1 hour. With clientId + clientSecret + refreshToken the driver renews them and stores the new pair.
 */
export interface RestreamConfig {
  accessToken?: string;
  refreshToken?: string;
  clientId?: string;
  clientSecret?: string;
}

const WS_URL = 'wss://chat.api.restream.io/ws';
const TOKEN_URL = 'https://api.restream.io/oauth/token';
/** Restream sends a heartbeat about every 45 s and says to reconnect after 60 s without one. */
const SILENCE_MS = 60_000;

/** eventSourceId → platform slug, used to namespace sender ids. */
export const RESTREAM_SOURCES: Record<number, { slug: string; name: string }> = {
  1: { slug: 'restream', name: 'Restream' },
  2: { slug: 'twitch', name: 'Twitch' },
  13: { slug: 'youtube', name: 'YouTube' },
  19: { slug: 'facebook', name: 'Facebook' },
  20: { slug: 'facebook-page', name: 'Facebook page' },
  24: { slug: 'dlive', name: 'DLive' },
  25: { slug: 'discord', name: 'Discord' },
  26: { slug: 'linkedin', name: 'LinkedIn' },
  27: { slug: 'trovo', name: 'Trovo' },
  28: { slug: 'x', name: 'X' },
  29: { slug: 'kick', name: 'Kick' },
  33: { slug: 'rumble', name: 'Rumble' },
};
const source = (id: unknown) => RESTREAM_SOURCES[Number(id)] ?? { slug: `source-${String(id)}`, name: `source ${String(id)}` };

interface RestreamFrame {
  action?: string;
  timestamp?: number;
  payload?: {
    eventSourceId?: number;
    reason?: string | null;
    status?: string;
    eventPayload?: {
      bot?: boolean;
      text?: string;
      liveChatMessageId?: string;
      twitchMessageId?: string | null;
      author?: { id?: string | number; username?: string; displayName?: string; nickname?: string | null; name?: string };
    };
  };
}

/**
 * Maps an `event` action. Restream says eventIdentifier is not unique, so only native platform ids are used as
 * platformMessageId; other messages fall back to the server's content hash.
 */
export function mapRestreamEvent(frame: RestreamFrame, now: number): NormalizedChatMessage | null {
  if (frame.action !== 'event') return null;
  const p = frame.payload;
  const ep = p?.eventPayload;
  const text = str(ep?.text);
  if (!p || !ep || ep.bot || !text) return null;
  const { slug, name } = source(p.eventSourceId);
  const a = ep.author ?? {};
  const authorId = str(a.id) ?? str(a.username);
  const nativeId = str(ep.liveChatMessageId) ?? str(ep.twitchMessageId);
  return fit({
    connector: 'restream',
    platformMessageId: nativeId ? `${slug}:${nativeId}` : undefined,
    senderId: authorId ? `${slug}:${authorId}` : undefined,
    senderName: str(a.displayName) ?? str(a.nickname) ?? str(a.name) ?? str(a.username) ?? `${name} viewer`,
    text,
    sentAt: typeof frame.timestamp === 'number' ? Math.round(frame.timestamp * 1000) : now,
  });
}

class Fatal extends Error {}

export function runRestream(cfg: RestreamConfig, sink: Sink, deps: Deps): DriverHandle {
  let accessToken = str(cfg.accessToken);
  let refreshToken = str(cfg.refreshToken);
  const clientId = str(cfg.clientId);
  const clientSecret = str(cfg.clientSecret);
  const canRefresh = Boolean(refreshToken && clientId && clientSecret);
  let fresh = false; // token renewed by this run and not yet rejected
  let stopped = false;
  let ws: SocketLike | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let watchdog: ReturnType<typeof setTimeout> | undefined;
  let attempt = 0;
  let quickFailures = 0;

  const stop = () => {
    stopped = true;
    clearTimeout(timer);
    clearTimeout(watchdog);
    drop(ws);
    ws = null;
  };
  const fail = (detail: string) => {
    if (stopped) return;
    stop();
    sink.status('error', detail);
  };
  const retry = (why: string) => {
    if (stopped) return;
    clearTimeout(watchdog);
    drop(ws);
    ws = null;
    const ms = backoffMs(attempt++, deps.random);
    sink.status('error', `${why}; reconnecting in ${secs(ms)}.`);
    timer = setTimeout(() => void connect(), ms);
  };

  async function renew() {
    const res = await deps.fetch(TOKEN_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        Authorization: `Basic ${Buffer.from(`${clientId}:${clientSecret}`).toString('base64')}`,
      },
      body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: refreshToken! }).toString(),
    });
    if (res.status === 400 || res.status === 401) {
      throw new Fatal('Restream rejected the refresh token or app credentials (revoked or already used). Sign in to Restream again and paste the new tokens.');
    }
    if (!res.ok) throw new Error(`token refresh failed (HTTP ${res.status})`);
    const body = (await res.json()) as { access_token?: string; refresh_token?: string };
    accessToken = str(body.access_token);
    refreshToken = str(body.refresh_token) ?? refreshToken;
    if (!accessToken) throw new Error('token refresh returned no access token');
    fresh = true;
    // The old pair stops working once a refresh succeeds, so the new one must be stored right away.
    sink.saveConfig({ accessToken, refreshToken });
  }

  async function connect() {
    if (stopped) return;
    try {
      if (canRefresh && !fresh) await renew();
    } catch (err) {
      return err instanceof Fatal ? fail(err.message) : retry(`Can't renew the Restream token (${errText(err)})`);
    }
    if (stopped) return;
    const sock = new deps.WebSocket(`${WS_URL}?accessToken=${encodeURIComponent(accessToken!)}`);
    ws = sock;
    let heard = false;
    const arm = () => {
      clearTimeout(watchdog);
      watchdog = setTimeout(() => retry('Restream went silent (no heartbeat)'), SILENCE_MS);
    };
    arm();
    sock.onmessage = (ev) => {
      const frame = parseJson(ev.data) as RestreamFrame | null;
      if (!frame) return;
      arm();
      if (!heard) {
        heard = true;
        attempt = quickFailures = 0;
        sink.status('connected', 'Connected to Restream chat.');
      }
      if (frame.action === 'connection_info' && frame.payload?.status === 'error') {
        sink.status('connected', `Connected to Restream, but ${source(frame.payload.eventSourceId).name} reports: ${frame.payload.reason ?? 'error'}.`);
      }
      const msg = mapRestreamEvent(frame, Date.now());
      if (msg) sink.messages([msg]);
    };
    sock.onclose = (ev) => {
      if (sock !== ws) return;
      if (heard) return retry(`Restream connection closed (code ${ev.code})`);
      // A connection that closes before any message usually means a bad or expired token.
      fresh = false;
      quickFailures++;
      if (!canRefresh && quickFailures >= 2) {
        return retry('Restream keeps closing the connection. The access token may have expired (they last 1 hour); add a refresh token and app credentials, or paste a new token');
      }
      retry(`Restream closed the connection (code ${ev.code})`);
    };
  }

  if (!accessToken && !canRefresh) fail('Add a Restream access token (or a refresh token with your app’s client ID and secret).');
  else void connect();
  return { stop };
}
