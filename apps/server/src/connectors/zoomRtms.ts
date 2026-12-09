import { createHmac } from 'node:crypto';
import type { NormalizedChatMessage } from '@meetdo/shared';

/**
 * Zoom Realtime Media Streams (RTMS), chat only.
 * Protocol: developers.zoom.us/docs/rtms (universal events, data types, media).
 * Flow: rtms_started webhook -> signaling WS handshake (1/2) -> media WS handshake (3/4, media_type CHAT)
 * -> client ready (7) on signaling -> chat frames (18). Both sockets get keep-alives (12 -> 13).
 */
export interface ZoomRtmsConfig {
  clientId: string;
  clientSecret: string;
  /** Webhook secret token, used to verify x-zm-signature and answer URL validation. */
  secretToken: string;
}

export const MSG = {
  SIGNAL_HANDSHAKE_REQ: 1,
  SIGNAL_HANDSHAKE_RESP: 2,
  DATA_HANDSHAKE_REQ: 3,
  DATA_HANDSHAKE_RESP: 4,
  CLIENT_READY_ACK: 7,
  STREAM_STATE_UPDATE: 8,
  KEEP_ALIVE_REQ: 12,
  KEEP_ALIVE_RESP: 13,
  MEDIA_DATA_CHAT: 18,
} as const;
const MEDIA_TYPE_CHAT = 16;
const STREAM_TERMINATED = 4;
const CHAT_SESSION_EVERYONE = 1;
const CHAT_OP_NEW = 1;
/** Status codes after which reconnecting cannot help (bad stream id, bad signature, chat not supported). */
const FATAL_STATUS = new Set([2, 3, 13]);

/** HMAC-SHA256(clientSecret, "clientId,instanceUuid,rtmsStreamId"), hex. */
export const rtmsSignature = (
  clientId: string,
  clientSecret: string,
  uuid: string,
  streamId: string,
) => createHmac('sha256', clientSecret).update(`${clientId},${uuid},${streamId}`).digest('hex');

export interface RtmsStart {
  /** Meetings send meeting_uuid, webinars webinar_uuid; the handshakes carry the same field. */
  idField: 'meeting_uuid' | 'webinar_uuid';
  uuid: string;
  streamId: string;
  serverUrl: string;
}

export const RTMS_STARTED = new Set(['meeting.rtms_started', 'webinar.rtms_started']);
export const RTMS_STOPPED = new Set(['meeting.rtms_stopped', 'webinar.rtms_stopped']);

/** Reads an rtms_started webhook body. */
export function parseRtmsStarted(body: { event?: unknown; payload?: unknown }): RtmsStart | null {
  if (typeof body.event !== 'string' || !RTMS_STARTED.has(body.event)) return null;
  const p = (body.payload ?? {}) as Record<string, unknown>;
  const idField =
    typeof p.webinar_uuid === 'string' && p.webinar_uuid ? 'webinar_uuid' : 'meeting_uuid';
  const uuid = p[idField];
  const streamId = p.rtms_stream_id;
  // server_urls may list several comma-separated URLs; the first is the signaling server.
  const serverUrl =
    typeof p.server_urls === 'string' ? p.server_urls.split(',')[0]?.trim() : undefined;
  if (typeof uuid !== 'string' || !uuid || typeof streamId !== 'string' || !streamId || !serverUrl)
    return null;
  return { idField, uuid, streamId, serverUrl };
}

/**
 * RTMS servers are Zoom's own wss hosts. The webhook that names them is signed with a secret the connector's
 * creator chose, so anything else is refused: otherwise the server could be pointed at internal addresses.
 */
export function isZoomRtmsUrl(url: string): boolean {
  try {
    const u = new URL(url);
    const host = u.hostname.toLowerCase();
    return u.protocol === 'wss:' && ['zoom.us', 'zoomgov.com'].some((d) => host === d || host.endsWith(`.${d}`));
  } catch {
    return false;
  }
}

/** Stream id from an rtms_stopped webhook body. */
export function parseRtmsStopped(body: { event?: unknown; payload?: unknown }): string | null {
  if (typeof body.event !== 'string' || !RTMS_STOPPED.has(body.event)) return null;
  const id = (body.payload as { rtms_stream_id?: unknown } | undefined)?.rtms_stream_id;
  return typeof id === 'string' && id ? id : null;
}

const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : undefined);

/** The docs describe chat `data` both as plain text and as a JSON object string; accept either. */
function chatText(data: unknown): string | undefined {
  const s = str(data);
  if (!s?.startsWith('{')) return s;
  try {
    const parsed = JSON.parse(s) as { text?: unknown };
    return str(parsed.text) ?? s;
  } catch {
    return s;
  }
}

/** Maps a media-socket frame to a chat message, or null for anything that is not a new public chat message. */
export function mapRtmsChat(frame: {
  msg_type?: unknown;
  content?: unknown;
}): NormalizedChatMessage | null {
  if (frame.msg_type !== MSG.MEDIA_DATA_CHAT || !frame.content) return null;
  const c = frame.content as Record<string, unknown>;
  const session = (c.chat_session as { type?: unknown } | undefined)?.type;
  if (session !== undefined && session !== CHAT_SESSION_EVERYONE) return null;
  if (c.operation_type !== undefined && c.operation_type !== CHAT_OP_NEW) return null;
  const text = chatText(c.data);
  if (!text) return null;
  const sender = (c.sender ?? {}) as { user_id?: unknown; user_name?: unknown };
  const senderName = str(sender.user_name) ?? 'Zoom attendee';
  const userId =
    typeof sender.user_id === 'number' || typeof sender.user_id === 'string'
      ? String(sender.user_id)
      : undefined;
  const ts = typeof c.timestamp === 'number' ? c.timestamp : Date.now();
  const sentAt = ts < 1e12 ? ts * 1000 : ts;
  return {
    connector: 'zoom-rtms',
    platformMessageId: (str(c.message_id) ?? `${userId ?? senderName}:${sentAt}:${text}`).slice(
      0,
      200,
    ),
    // Zoom user ids are per-session: they change when someone rejoins.
    senderId: userId,
    senderName: senderName.slice(0, 200),
    text: text.slice(0, 2000),
    sentAt: Math.trunc(sentAt),
  };
}

type Socket = Pick<WebSocket, 'send' | 'close' | 'addEventListener'>;

export interface RtmsStreamOptions {
  clientId: string;
  clientSecret: string;
  start: RtmsStart;
  onMessage(msg: NormalizedChatMessage): void;
  /** connected: chat flowing; reconnecting: transient; error: gave up. */
  onStatus(status: 'connected' | 'reconnecting' | 'error', detail: string): void;
  /** Called once when the stream ends for good (terminated, stopped, or gave up). */
  onEnd(reason: string): void;
  connect?: (url: string) => Socket;
  maxRetries?: number;
  /** Reconnect when no frame (keep-alives come every 10s) arrives for this long. Zoom suggests 65s. */
  silenceMs?: number;
}

/** Opens and maintains one RTMS stream. Best effort: Zoom does not replay chat missed while disconnected. */
export function startRtmsStream(opts: RtmsStreamOptions): { stop(reason?: string): void } {
  const connect = opts.connect ?? ((url: string) => new WebSocket(url));
  const maxRetries = opts.maxRetries ?? 5;
  const silenceMs = opts.silenceMs ?? 65_000;
  const { idField, uuid, streamId, serverUrl } = opts.start;
  const signature = () => rtmsSignature(opts.clientId, opts.clientSecret, uuid, streamId);
  let signal: Socket | null = null;
  let media: Socket | null = null;
  let ended = false;
  let attempts = 0;
  let retryTimer: ReturnType<typeof setTimeout> | undefined;
  let silenceTimer: ReturnType<typeof setTimeout> | undefined;

  const send = (ws: Socket | null, msg: object) => {
    try {
      ws?.send(JSON.stringify(msg));
    } catch {
      // Socket already closing; the close handler deals with it.
    }
  };
  const closeSockets = () => {
    const [s, m] = [signal, media];
    signal = media = null;
    s?.close();
    m?.close();
  };
  const end = (reason: string) => {
    if (ended) return;
    ended = true;
    clearTimeout(retryTimer);
    clearTimeout(silenceTimer);
    closeSockets();
    opts.onEnd(reason);
  };
  const fail = (detail: string, fatal = false) => {
    if (ended) return;
    closeSockets();
    clearTimeout(silenceTimer);
    if (fatal || attempts >= maxRetries) {
      opts.onStatus('error', detail);
      end(detail);
      return;
    }
    attempts++;
    opts.onStatus('reconnecting', `${detail}. Reconnecting (${attempts}/${maxRetries})`);
    retryTimer = setTimeout(openSignal, Math.min(30_000, 1000 * 2 ** (attempts - 1)));
  };
  const alive = () => {
    clearTimeout(silenceTimer);
    silenceTimer = setTimeout(() => fail('No keep-alive from Zoom'), silenceMs);
  };
  const parse = (data: unknown): Record<string, unknown> | null => {
    try {
      const text = typeof data === 'string' ? data : new TextDecoder().decode(data as ArrayBuffer);
      return JSON.parse(text) as Record<string, unknown>;
    } catch {
      return null;
    }
  };
  /** Wires close/error so only the current socket pair triggers reconnects. */
  const watch = (ws: Socket, name: string) => {
    ws.addEventListener('close', () => {
      if (ws === signal || ws === media) fail(`${name} connection closed`);
    });
    ws.addEventListener('error', () => {
      if (ws === signal || ws === media) fail(`${name} connection error`);
    });
  };

  const dial = (url: string): Socket | null => {
    if (!isZoomRtmsUrl(url)) {
      fail(`Refused ${url}: RTMS servers must be wss:// addresses on zoom.us`, true);
      return null;
    }
    try {
      return connect(url);
    } catch (err) {
      fail(`Cannot open ${url}: ${err instanceof Error ? err.message : String(err)}`, true);
      return null;
    }
  };

  function openMedia(url: string) {
    const ws = dial(url);
    if (!ws) return;
    media = ws;
    watch(ws, 'Media');
    ws.addEventListener('open', () =>
      send(ws, {
        msg_type: MSG.DATA_HANDSHAKE_REQ,
        protocol_version: 1,
        sequence: 1,
        [idField]: uuid,
        rtms_stream_id: streamId,
        signature: signature(),
        media_type: MEDIA_TYPE_CHAT,
      }),
    );
    ws.addEventListener('message', (ev) => {
      if (ws !== media) return;
      const msg = parse(ev.data);
      if (!msg) return;
      alive();
      if (msg.msg_type === MSG.KEEP_ALIVE_REQ)
        send(ws, { msg_type: MSG.KEEP_ALIVE_RESP, timestamp: msg.timestamp });
      else if (msg.msg_type === MSG.DATA_HANDSHAKE_RESP) {
        if (msg.status_code !== 0)
          return fail(
            `Media handshake failed: ${String(msg.reason || msg.status_code)}`,
            FATAL_STATUS.has(Number(msg.status_code)),
          );
        attempts = 0;
        send(signal, { msg_type: MSG.CLIENT_READY_ACK, rtms_stream_id: streamId });
        opts.onStatus('connected', 'Receiving Zoom chat over RTMS (Everyone chat only)');
      } else {
        const chat = mapRtmsChat(msg);
        if (chat) opts.onMessage(chat);
      }
    });
  }

  function openSignal() {
    if (ended) return;
    const ws = dial(serverUrl);
    if (!ws) return;
    signal = ws;
    alive();
    watch(ws, 'Signaling');
    ws.addEventListener('open', () =>
      send(ws, {
        msg_type: MSG.SIGNAL_HANDSHAKE_REQ,
        protocol_version: 1,
        sequence: 1,
        [idField]: uuid,
        rtms_stream_id: streamId,
        signature: signature(),
      }),
    );
    ws.addEventListener('message', (ev) => {
      if (ws !== signal) return;
      const msg = parse(ev.data);
      if (!msg) return;
      alive();
      if (msg.msg_type === MSG.KEEP_ALIVE_REQ)
        send(ws, { msg_type: MSG.KEEP_ALIVE_RESP, timestamp: msg.timestamp });
      else if (msg.msg_type === MSG.SIGNAL_HANDSHAKE_RESP) {
        if (msg.status_code !== 0)
          return fail(
            `Signaling handshake failed: ${String(msg.reason || msg.status_code)}`,
            FATAL_STATUS.has(Number(msg.status_code)),
          );
        const urls = (msg.media_server as { server_urls?: { all?: unknown } } | undefined)
          ?.server_urls;
        if (typeof urls?.all !== 'string')
          return fail('Signaling handshake returned no media server', true);
        openMedia(urls.all);
      } else if (msg.msg_type === MSG.STREAM_STATE_UPDATE && msg.state === STREAM_TERMINATED) {
        end(
          `Zoom ended the stream${msg.reason !== undefined ? ` (reason ${String(msg.reason)})` : ''}`,
        );
      }
    });
  }

  openSignal();
  return { stop: (reason = 'Stopped') => end(reason) };
}
