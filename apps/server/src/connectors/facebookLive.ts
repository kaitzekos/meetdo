import type { NormalizedChatMessage } from '@meetdo/shared';

/** Facebook Live comments on a Page's live video. */
export interface FacebookLiveConfig {
  pageAccessToken: string;
  liveVideoId: string;
}

const STREAM = 'https://streaming-graph.facebook.com';
const GRAPH = 'https://graph.facebook.com';
const FIELDS = 'id,from{name,id},message,created_time';
export const POLL_MS = 3_000;
/** Facebook sends ": ping" comments on an open stream; silence this long means the connection is dead. */
const IDLE_MS = 60_000;
/** Consecutive "not available" stream errors before switching to polling. */
const STREAM_ATTEMPTS = 3;

export interface SseEvent {
  event: string;
  data: string;
  id?: string;
}

/** Minimal Server-Sent Events parser (WHATWG rules). Feed decoded text in any chunk sizes. */
export function createSseParser(onEvent: (e: SseEvent) => void) {
  let buf = '';
  let data: string[] = [];
  let event = '';
  let id: string | undefined;

  const line = (l: string) => {
    if (l === '') {
      if (data.length) onEvent({ event: event || 'message', data: data.join('\n'), id });
      data = [];
      event = '';
      return;
    }
    if (l.startsWith(':')) return;
    const i = l.indexOf(':');
    const field = i < 0 ? l : l.slice(0, i);
    let value = i < 0 ? '' : l.slice(i + 1);
    if (value.startsWith(' ')) value = value.slice(1);
    if (field === 'data') data.push(value);
    else if (field === 'event') event = value;
    else if (field === 'id') id = value;
  };

  return {
    push(chunk: string) {
      buf += chunk;
      let start = 0;
      for (let i = 0; i < buf.length; i++) {
        const c = buf[i];
        if (c !== '\n' && c !== '\r') continue;
        // A trailing \r may be the first half of \r\n: wait for the next chunk.
        if (c === '\r' && i === buf.length - 1) break;
        line(buf.slice(start, i));
        if (c === '\r' && buf[i + 1] === '\n') i++;
        start = i + 1;
      }
      buf = buf.slice(start);
    },
  };
}

interface FacebookComment {
  id?: string;
  message?: string;
  created_time?: string;
  from?: { id?: string; name?: string };
}

const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : undefined);

/** Maps a live comment. `from` is missing when the token cannot see the commenter; they then share one identity. */
export function mapFacebookComment(raw: unknown, nowMs: number): NormalizedChatMessage | null {
  const c = (raw ?? {}) as FacebookComment;
  const id = str(c.id);
  const text = str(c.message);
  if (!id || !text) return null;
  // Facebook uses "+0000" offsets; make them ISO 8601 for Date.parse.
  const sentAt = Date.parse((c.created_time ?? '').replace(/([+-]\d{2})(\d{2})$/, '$1:$2'));
  return {
    connector: 'facebook',
    platformMessageId: id.slice(0, 200),
    senderId: str(c.from?.id)?.slice(0, 200),
    senderName: (str(c.from?.name) ?? 'Facebook viewer').slice(0, 200),
    text: text.slice(0, 2000),
    sentAt: Number.isFinite(sentAt) ? sentAt : nowMs,
  };
}

type ErrorKind = 'auth' | 'rate' | 'unavailable' | 'transient';

export class FacebookError extends Error {
  constructor(
    readonly kind: ErrorKind,
    message: string,
  ) {
    super(message);
  }
}

/** Turns a Graph error body into a kind and an operator sentence. Codes: developers.facebook.com/docs/graph-api/guides/error-handling */
export function classifyFacebookError(status: number, body: unknown): FacebookError {
  const e = ((body ?? {}) as { error?: { code?: number; message?: string } }).error ?? {};
  const code = e.code;
  const msg = str(e.message)?.slice(0, 200);
  if (code === 190 || code === 102)
    return new FacebookError(
      'auth',
      'Facebook rejected the Page access token (expired or revoked). Paste a fresh token.',
    );
  if (code === 10 || (code !== undefined && code >= 200 && code < 300))
    return new FacebookError(
      'auth',
      `The token cannot read this video's comments${msg ? ` (${msg})` : ''}. It needs pages_read_engagement and pages_read_user_content.`,
    );
  if (status === 429 || code === 4 || code === 17 || code === 32 || code === 613 || code === 80001)
    return new FacebookError('rate', 'Facebook rate limit reached.');
  if (status === 404 || code === 100)
    return new FacebookError(
      'unavailable',
      `Facebook could not open live comments for this video${msg ? ` (${msg})` : ''}. Check the live video id.`,
    );
  return new FacebookError('transient', `Facebook error ${status}${msg ? `: ${msg}` : ''}.`);
}

export interface FacebookDeps {
  fetch: typeof fetch;
  sleep(ms: number, signal: AbortSignal): Promise<void>;
  random(): number;
  now(): number;
  status(status: 'connected' | 'error', detail: string): void;
  ingest(messages: NormalizedChatMessage[]): void;
}

/** Jittered exponential backoff: 50-100% of base * 2^failures, capped at 5 minutes. */
export function backoffMs(failures: number, base: number, random: () => number): number {
  const full = Math.min(5 * 60_000, base * 2 ** Math.min(failures, 8));
  return Math.round(full * (0.5 + random() * 0.5));
}

async function failure(res: Response): Promise<FacebookError> {
  return classifyFacebookError(res.status, await res.json().catch(() => ({})));
}

/** Reads the SSE stream until it ends. Returns how many comments arrived. */
async function streamOnce(
  cfg: FacebookLiveConfig,
  deps: FacebookDeps,
  signal: AbortSignal,
): Promise<number> {
  const local = new AbortController();
  const onAbort = () => local.abort();
  signal.addEventListener('abort', onAbort);
  let idle = setTimeout(onAbort, IDLE_MS);
  try {
    const qs = new URLSearchParams({
      access_token: cfg.pageAccessToken.trim(),
      comment_rate: 'ten_per_second',
      fields: FIELDS,
    });
    const res = await deps.fetch(
      `${STREAM}/${encodeURIComponent(cfg.liveVideoId.trim())}/live_comments?${qs}`,
      {
        headers: { accept: 'text/event-stream' },
        signal: local.signal,
      },
    );
    if (!res.ok || !res.body) throw await failure(res);
    deps.status(
      'connected',
      'Connected to the Facebook Live comment stream. Waiting for comments.',
    );
    let count = 0;
    let streamError = null as FacebookError | null;
    const batch: NormalizedChatMessage[] = [];
    const parser = createSseParser((e) => {
      let json: unknown;
      try {
        json = JSON.parse(e.data);
      } catch {
        return;
      }
      if ((json as { error?: unknown }).error) streamError = classifyFacebookError(200, json);
      const m = mapFacebookComment(json, deps.now());
      if (m) batch.push(m);
    });
    const decoder = new TextDecoder();
    const reader = res.body.getReader();
    try {
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        clearTimeout(idle);
        idle = setTimeout(onAbort, IDLE_MS);
        parser.push(decoder.decode(value, { stream: true }));
        if (batch.length) {
          count += batch.length;
          deps.ingest(batch.splice(0));
        }
        if (streamError) throw streamError;
      }
    } finally {
      reader.cancel().catch(() => {});
    }
    return count;
  } finally {
    clearTimeout(idle);
    signal.removeEventListener('abort', onAbort);
  }
}

/** One poll of the comments edge. Returns the newest created_time seen (epoch seconds). */
async function pollOnce(
  cfg: FacebookLiveConfig,
  deps: FacebookDeps,
  signal: AbortSignal,
  since: number,
): Promise<number> {
  const qs = new URLSearchParams({
    access_token: cfg.pageAccessToken.trim(),
    order: 'reverse_chronological',
    filter: 'stream',
    live_filter: 'no_filter',
    fields: FIELDS,
    limit: '100',
    since: String(since),
  });
  const res = await deps.fetch(
    `${GRAPH}/${encodeURIComponent(cfg.liveVideoId.trim())}/comments?${qs}`,
    { signal },
  );
  if (!res.ok) throw await failure(res);
  const json = (await res.json().catch(() => ({}))) as { data?: unknown[] };
  const msgs = (json.data ?? [])
    .map((c) => mapFacebookComment(c, deps.now()))
    .filter((m): m is NormalizedChatMessage => m !== null);
  if (msgs.length) deps.ingest(msgs.reverse());
  // Overlap by one second: `since` is coarse and ingest drops duplicates by comment id.
  return msgs.reduce((max, m) => Math.max(max, Math.floor(m.sentAt / 1000) - 1), since);
}

/** Runs until stopped or the token is rejected. Streams first; polls when streaming is not available. */
export async function runFacebookLive(
  cfg: FacebookLiveConfig,
  deps: FacebookDeps,
  signal: AbortSignal,
): Promise<void> {
  let failures = 0;
  let streamMisses = 0;
  let polling = false;
  let since = Math.floor(deps.now() / 1000) - 60;
  while (!signal.aborted) {
    let base = 2_000;
    try {
      if (polling) {
        since = await pollOnce(cfg, deps, signal, since);
        if (failures) deps.status('connected', 'Polling Facebook Live comments every few seconds.');
        failures = 0;
        await deps.sleep(POLL_MS, signal);
        continue;
      }
      const got = await streamOnce(cfg, deps, signal);
      streamMisses = 0;
      // A stream that closes after delivering comments is a normal reconnect; one that closes empty backs off.
      failures = got ? 0 : failures + 1;
    } catch (err) {
      if (signal.aborted) return;
      const e =
        err instanceof FacebookError
          ? err
          : new FacebookError('transient', 'Lost the connection to Facebook.');
      if (e.kind === 'auth') {
        deps.status('error', e.message);
        return;
      }
      if (e.kind === 'unavailable' && !polling && ++streamMisses >= STREAM_ATTEMPTS) {
        polling = true;
        failures = 0;
        deps.status(
          'connected',
          'Live comment streaming is not available for this video. Polling comments every few seconds instead.',
        );
        continue;
      }
      if (e.kind === 'rate') base = 60_000;
      const delay = backoffMs(failures, base, deps.random);
      failures++;
      deps.status('error', `${e.message} Reconnecting in ${Math.round(delay / 1000)}s.`);
      await deps.sleep(delay, signal);
      continue;
    }
    await deps.sleep(backoffMs(failures, base, deps.random), signal);
  }
}

/** Resolves after ms, or right away when the signal aborts. */
export function abortableSleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal.aborted) return resolve();
    const t = setTimeout(done, ms);
    function done() {
      clearTimeout(t);
      signal.removeEventListener('abort', done);
      resolve();
    }
    signal.addEventListener('abort', done);
  });
}

/** "Test connection": reads the live video's status with the Page token. */
export async function checkFacebook(
  cfg: Partial<FacebookLiveConfig>,
  fetchFn: typeof fetch,
): Promise<{ ok: boolean; detail: string }> {
  const token = str(cfg.pageAccessToken);
  const videoId = str(cfg.liveVideoId);
  if (!token || !videoId)
    return { ok: false, detail: 'Fill in the Page access token and the live video id.' };
  try {
    const qs = new URLSearchParams({ access_token: token, fields: 'status,title' });
    const res = await fetchFn(`${GRAPH}/${encodeURIComponent(videoId)}?${qs}`, {
      signal: AbortSignal.timeout(10_000),
    });
    const body = (await res.json().catch(() => ({}))) as { status?: string };
    if (!res.ok) return { ok: false, detail: classifyFacebookError(res.status, body).message };
    const status = str(body.status)?.toUpperCase();
    if (status === 'LIVE') return { ok: true, detail: 'The token works and the video is live.' };
    if (status === 'VOD' || status === 'LIVE_STOPPED')
      return { ok: false, detail: 'This live video has ended; there are no new comments to read.' };
    return {
      ok: true,
      detail: `The token works. The video is not live yet${status ? ` (${status.toLowerCase().replace(/_/g, ' ')})` : ''}.`,
    };
  } catch (err) {
    return {
      ok: false,
      detail: `Can't reach Facebook (${err instanceof Error ? err.message : 'network error'}).`,
    };
  }
}
