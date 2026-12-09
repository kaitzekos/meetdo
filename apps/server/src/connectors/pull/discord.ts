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

/** One Discord text channel via Gateway v10. */
export interface DiscordConfig {
  botToken?: string;
  channelId?: string;
}

export const DISCORD_GATEWAY = 'wss://gateway.discord.gg/?v=10&encoding=json';
const API = 'https://discord.com/api/v10';
/** GUILD_MESSAGES (1 << 9) + MESSAGE_CONTENT (1 << 15, privileged). */
export const DISCORD_INTENTS = (1 << 9) | (1 << 15);

/** Close codes Discord marks as not reconnectable, with what the operator should do. */
const FATAL_CLOSE: Record<number, string> = {
  4004: 'Discord rejected the bot token. Copy it again from Developer Portal → Bot → Reset Token.',
  4010: 'Discord rejected the shard settings.',
  4011: 'This bot is in too many servers for one connection (sharding required).',
  4012: 'Discord rejected the gateway version. Update meetdo.',
  4013: 'Discord rejected the gateway intents. Update meetdo.',
  4014: 'Turn on Message Content Intent in Developer Portal → Bot → Privileged Gateway Intents, then re-enable this source.',
};

interface DiscordMessage {
  id?: string;
  channel_id?: string;
  type?: number;
  content?: string;
  timestamp?: string;
  webhook_id?: string;
  author?: { id?: string; username?: string; global_name?: string | null; bot?: boolean };
  member?: { nick?: string | null };
}

/** Maps a MESSAGE_CREATE payload from the chosen channel. Bots, webhooks and system messages are skipped. */
export function mapDiscordMessage(
  d: DiscordMessage,
  channelId: string,
  now: number,
): NormalizedChatMessage | null {
  if (d.channel_id !== channelId || d.author?.bot || d.webhook_id) return null;
  if (d.type !== undefined && d.type !== 0 && d.type !== 19) return null; // 0 default, 19 reply
  const text = str(d.content);
  if (!text || !d.author) return null;
  const ts = d.timestamp ? Date.parse(d.timestamp) : NaN;
  return fit({
    connector: 'discord',
    platformMessageId: str(d.id),
    senderId: str(d.author.id),
    senderName:
      str(d.member?.nick) ??
      str(d.author.global_name) ??
      str(d.author.username) ??
      'Discord member',
    text,
    sentAt: Number.isFinite(ts) ? ts : now,
  });
}

const NO_CHANNEL =
  'The bot cannot see that channel. Invite it to the server and give it View Channel and Read Message History there.';
/** Application flags that mean Message Content Intent is on (verified or unverified bots). */
const MESSAGE_CONTENT_FLAGS = (1 << 18) | (1 << 19);

async function lookupChannel(
  token: string,
  channelId: string,
  deps: Deps,
  signal?: AbortSignal,
): Promise<{ name?: string; problem?: string }> {
  const res = await deps.fetch(`${API}/channels/${encodeURIComponent(channelId)}`, {
    headers: { Authorization: `Bot ${token}` },
    signal,
  });
  if (res.status === 401) return { problem: FATAL_CLOSE[4004] };
  if (res.status === 403 || res.status === 404) return { problem: NO_CHANNEL };
  if (!res.ok) return {};
  return { name: str(((await res.json()) as { name?: string }).name) };
}

/** Checks the token, that the bot sees the channel, and that Message Content Intent is on. */
export async function checkDiscord(cfg: DiscordConfig, deps: Deps): Promise<CheckResult> {
  const token = str(cfg.botToken);
  const channelId = str(cfg.channelId);
  if (!token || !channelId)
    return { ok: false, detail: 'Add the Discord bot token and the channel ID.' };
  const signal = AbortSignal.timeout(CHECK_TIMEOUT_MS);
  try {
    const found = await lookupChannel(token, channelId, deps, signal);
    if (found.problem) return { ok: false, detail: found.problem };
    const app = await deps.fetch(`${API}/applications/@me`, {
      headers: { Authorization: `Bot ${token}` },
      signal,
    });
    if (app.ok) {
      const flags = Number(((await app.json()) as { flags?: number }).flags) || 0;
      if (!(flags & MESSAGE_CONTENT_FLAGS)) return { ok: false, detail: FATAL_CLOSE[4014]! };
    }
    return {
      ok: true,
      detail: `The bot can read ${found.name ? `#${found.name}` : 'that channel'}.`,
    };
  } catch (err) {
    return { ok: false, detail: `Can't reach Discord (${errText(err)}).` };
  }
}

export function runDiscord(cfg: DiscordConfig, sink: Sink, deps: Deps): DriverHandle {
  const token = str(cfg.botToken);
  const channelId = str(cfg.channelId);
  let stopped = false;
  let ws: SocketLike | null = null;
  let heartbeat: ReturnType<typeof setTimeout> | undefined;
  let reconnectTimer: ReturnType<typeof setTimeout> | undefined;
  let attempt = 0;
  let seq: number | null = null;
  let session: { id: string; resumeUrl: string } | null = null;
  let channelName = channelId ?? '';

  const clear = () => {
    clearTimeout(heartbeat);
    clearInterval(heartbeat);
    clearTimeout(reconnectTimer);
  };
  const stop = () => {
    stopped = true;
    clear();
    drop(ws);
    ws = null;
  };
  const fail = (detail: string) => {
    if (stopped) return;
    stop();
    sink.status('error', detail);
  };
  /** Drops the socket and reconnects; resumes when a session is still known. */
  const reconnect = (why: string | null, ms = backoffMs(attempt++, deps.random)) => {
    if (stopped) return;
    clear();
    drop(ws, 4000); // a non-1000 close keeps the session resumable
    ws = null;
    if (why) sink.status('error', `${why}; reconnecting in ${secs(ms)}.`);
    reconnectTimer = setTimeout(open, ms);
  };
  const send = (op: number, d: unknown) => ws?.send(JSON.stringify({ op, d }));

  function open() {
    const sock = new deps.WebSocket(
      session ? `${session.resumeUrl}/?v=10&encoding=json` : DISCORD_GATEWAY,
    );
    ws = sock;
    let acked = true;
    sock.onmessage = (ev) => {
      const p = parseJson(ev.data) as {
        op?: number;
        d?: unknown;
        s?: number | null;
        t?: string | null;
      } | null;
      if (!p) return;
      if (typeof p.s === 'number') seq = p.s;
      switch (p.op) {
        case 10: {
          const interval =
            Number((p.d as { heartbeat_interval?: number }).heartbeat_interval) || 41_250;
          const beat = () => {
            if (!acked) return reconnect('Discord stopped answering heartbeats', 0);
            acked = false;
            send(1, seq);
          };
          heartbeat = setTimeout(() => {
            beat();
            heartbeat = setInterval(beat, interval);
          }, interval * deps.random());
          if (session) send(6, { token, session_id: session.id, seq });
          else
            send(2, {
              token,
              intents: DISCORD_INTENTS,
              properties: { os: process.platform, browser: 'meetdo', device: 'meetdo' },
            });
          break;
        }
        case 11:
          acked = true;
          break;
        case 1:
          send(1, seq);
          break;
        case 7:
          reconnect(null, 0);
          break;
        case 9:
          if (!p.d) {
            session = null;
            seq = null;
          }
          reconnect(null, 1000 + deps.random() * 4000);
          break;
        case 0:
          if (p.t === 'READY') {
            const d = p.d as { session_id?: string; resume_gateway_url?: string };
            if (d.session_id && d.resume_gateway_url)
              session = { id: d.session_id, resumeUrl: d.resume_gateway_url.replace(/\/+$/, '') };
          }
          if (p.t === 'READY' || p.t === 'RESUMED') {
            attempt = 0;
            sink.status('connected', `Reading Discord channel #${channelName}.`);
          } else if (p.t === 'MESSAGE_CREATE') {
            const msg = mapDiscordMessage(p.d as DiscordMessage, channelId!, Date.now());
            if (msg) sink.messages([msg]);
          }
          break;
      }
    };
    sock.onclose = (ev) => {
      if (sock !== ws) return;
      const fatal = FATAL_CLOSE[ev.code];
      if (fatal) return fail(fatal);
      if (ev.code === 4007 || ev.code === 4009) {
        session = null;
        seq = null;
      }
      reconnect(`Discord connection closed (code ${ev.code})`);
    };
  }

  /** One REST call up front turns a wrong token or channel into a clear message. */
  async function start() {
    try {
      const found = await lookupChannel(token!, channelId!, deps);
      if (stopped) return;
      if (found.problem) return fail(found.problem);
      channelName = found.name ?? channelName;
    } catch (err) {
      if (stopped) return;
      return reconnectStart(`Can't reach Discord (${errText(err)})`);
    }
    if (!stopped) open();
  }
  const reconnectStart = (why: string) => {
    const ms = backoffMs(attempt++, deps.random);
    sink.status('error', `${why}; retrying in ${secs(ms)}.`);
    reconnectTimer = setTimeout(() => void start(), ms);
  };

  if (!token || !channelId) fail('Add the Discord bot token and the channel ID.');
  else void start();
  return { stop };
}
