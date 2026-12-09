import { describe, expect, it } from 'vitest';
import type { NormalizedChatMessage } from '@meetdo/shared';
import {
  backoffMs,
  classifyFacebookError,
  createSseParser,
  mapFacebookComment,
  runFacebookLive,
  type FacebookDeps,
  type SseEvent,
} from './facebookLive';

/** Recorded-style live_comments stream: pings, a CRLF event, an LF event, a multi-line event. */
const comment = (id: string, name: string, message: string) =>
  JSON.stringify({ created_time: '2026-12-09T18:02:11+0000', id, from: { id: `u-${id}`, name }, message });
const sample =
  `: ping\n\n` +
  `data: ${comment('911_1', 'Kerry Fisher', 'Nominate Byron 👍')}\r\n\r\n` +
  `: ping\n` +
  `event: message\nid: 7\ndata: ${comment('911_2', 'Ana Ruiz', 'Jane Doe')}\n\n` +
  `data: first\ndata:second\n\n`;

function parseAll(chunks: string[]): SseEvent[] {
  const out: SseEvent[] = [];
  const p = createSseParser((e) => out.push(e));
  for (const c of chunks) p.push(c);
  return out;
}

describe('SSE parser', () => {
  const expected = parseAll([sample]);

  it('parses events, skipping comments and pings', () => {
    expect(expected.map((e) => e.data)).toEqual([comment('911_1', 'Kerry Fisher', 'Nominate Byron 👍'), comment('911_2', 'Ana Ruiz', 'Jane Doe'), 'first\nsecond']);
    expect(expected[1]).toMatchObject({ event: 'message', id: '7' });
  });

  it('gives the same events however the stream is chunked', () => {
    for (let i = 1; i < sample.length; i++) expect(parseAll([sample.slice(0, i), sample.slice(i)])).toEqual(expected);
    expect(parseAll([...sample])).toEqual(expected);
  });

  it('handles CR-only line endings and a CRLF split across chunks', () => {
    // A final \r is held until the next chunk shows whether \n follows.
    expect(parseAll(['data: a\r', '\r', 'data: b\r\r']).map((e) => e.data)).toEqual(['a']);
    expect(parseAll(['data: a\r', '\r', 'data: b\r\r', 'data: c']).map((e) => e.data)).toEqual(['a', 'b']);
    expect(parseAll(['data: a\r', '\n\r', '\n']).map((e) => e.data)).toEqual(['a']);
  });

  it('drops an unterminated event', () => {
    expect(parseAll(['data: half'])).toEqual([]);
  });
});

describe('facebook comment mapping', () => {
  it('maps a live comment', () => {
    expect(mapFacebookComment(JSON.parse(comment('911_1', 'Kerry Fisher', ' Byron Lazine ')), 0)).toEqual({
      connector: 'facebook',
      platformMessageId: '911_1',
      senderId: 'u-911_1',
      senderName: 'Kerry Fisher',
      text: 'Byron Lazine',
      sentAt: Date.parse('2026-12-09T18:02:11Z'),
    });
  });

  it('handles comments without a visible commenter, and skips empty ones', () => {
    expect(mapFacebookComment({ id: '1', message: 'hi', created_time: 'bad' }, 5)).toMatchObject({ senderName: 'Facebook viewer', senderId: undefined, sentAt: 5 });
    expect(mapFacebookComment({ id: '1', message: '  ' }, 0)).toBeNull();
    expect(mapFacebookComment({ message: 'x' }, 0)).toBeNull();
  });
});

describe('facebook errors and backoff', () => {
  it('classifies token, permission, rate-limit and missing-video errors', () => {
    expect(classifyFacebookError(400, { error: { code: 190, error_subcode: 463, message: 'Session has expired' } }).kind).toBe('auth');
    expect(classifyFacebookError(403, { error: { code: 200, message: 'Permissions error' } }).kind).toBe('auth');
    expect(classifyFacebookError(400, { error: { code: 32, message: 'Page request limit reached' } }).kind).toBe('rate');
    expect(classifyFacebookError(429, {}).kind).toBe('rate');
    expect(classifyFacebookError(400, { error: { code: 100, message: 'Unsupported get request' } }).kind).toBe('unavailable');
    expect(classifyFacebookError(503, {}).kind).toBe('transient');
  });

  it('backs off exponentially with jitter and a cap', () => {
    expect(backoffMs(0, 2_000, () => 0)).toBe(1_000);
    expect(backoffMs(0, 2_000, () => 1)).toBe(2_000);
    expect(backoffMs(3, 2_000, () => 1)).toBe(16_000);
    expect(backoffMs(20, 2_000, () => 1)).toBe(300_000);
  });
});

/** A streaming Response that yields the given byte chunks, then closes. */
function streamResponse(chunks: (string | Uint8Array)[]) {
  const enc = new TextEncoder();
  return new Response(
    new ReadableStream<Uint8Array>({
      start(controller) {
        for (const c of chunks) controller.enqueue(typeof c === 'string' ? enc.encode(c) : c);
        controller.close();
      },
    }),
    { headers: { 'content-type': 'text/event-stream' } },
  );
}

function harness(responses: (() => Response)[], maxCalls = responses.length) {
  const abort = new AbortController();
  const urls: string[] = [];
  const sleeps: number[] = [];
  const ingested: NormalizedChatMessage[] = [];
  const statuses: [string, string][] = [];
  const deps: FacebookDeps = {
    fetch: (async (input: string | URL | Request) => {
      urls.push(String(input));
      const next = responses[urls.length - 1] ?? responses.at(-1)!;
      if (urls.length >= maxCalls) queueMicrotask(() => abort.abort());
      return next();
    }) as typeof fetch,
    sleep: async (ms) => void sleeps.push(ms),
    random: () => 1,
    now: () => Date.parse('2026-12-09T18:00:00Z'),
    status: (s, d) => statuses.push([s, d]),
    ingest: (m) => ingested.push(...m),
  };
  return { deps, abort, urls, sleeps, ingested, statuses, run: () => runFacebookLive({ pageAccessToken: 'EAAG-secret', liveVideoId: '911' }, deps, abort.signal) };
}

const errorResponse = (status: number, error: object) => () => Response.json({ error }, { status });

describe('facebook live runner', () => {
  it('streams comments, decoding UTF-8 split across chunks, and reconnects with backoff', async () => {
    const bytes = new TextEncoder().encode(`data: ${comment('c1', 'Kerry', 'Byron 👍')}\n\n`);
    const cut = bytes.length - 6; // inside the emoji
    const h = harness([
      () => streamResponse([': ping\n\n', bytes.slice(0, cut), bytes.slice(cut)]),
      errorResponse(500, { message: 'Service unavailable', code: 2 }),
      () => streamResponse([`data: ${comment('c2', 'Ana', 'Jane Doe')}\n\n`]),
    ]);
    await h.run();
    expect(h.urls[0]).toBe(
      'https://streaming-graph.facebook.com/911/live_comments?access_token=EAAG-secret&comment_rate=ten_per_second&fields=id%2Cfrom%7Bname%2Cid%7D%2Cmessage%2Ccreated_time',
    );
    expect(h.ingested.map((m) => m.text)).toEqual(['Byron 👍', 'Jane Doe']);
    expect(h.sleeps[0]).toBe(2_000); // normal reconnect after a stream that delivered comments
    expect(h.statuses.some(([s, d]) => s === 'error' && /Facebook error 500.*Reconnecting in 2s/.test(d))).toBe(true);
    expect(h.statuses.flat().join(' ')).not.toContain('EAAG-secret');
  });

  it('stops and reports when the token is rejected', async () => {
    const h = harness([errorResponse(400, { code: 190, error_subcode: 463, message: 'Error validating access token: Session has expired' })], 99);
    await h.run();
    expect(h.urls).toHaveLength(1);
    expect(h.statuses.at(-1)).toEqual(['error', 'Facebook rejected the Page access token (expired or revoked). Paste a fresh token.']);
  });

  it('waits at least a minute when rate limited', async () => {
    const h = harness([errorResponse(400, { code: 32, message: 'Page request limit reached' }), () => streamResponse([])]);
    await h.run();
    expect(h.sleeps[0]).toBe(60_000);
  });

  it('falls back to polling when streaming is not available', async () => {
    const unavailable = errorResponse(400, { code: 100, message: 'Unsupported get request' });
    const h = harness(
      [unavailable, unavailable, unavailable, () => Response.json({ data: [JSON.parse(comment('p2', 'Ana', 'second')), JSON.parse(comment('p1', 'Kerry', 'first'))] })],
      4,
    );
    await h.run();
    expect(h.urls[3]).toMatch(/^https:\/\/graph\.facebook\.com\/911\/comments\?/);
    const qs = new URL(h.urls[3]!).searchParams;
    expect(qs.get('order')).toBe('reverse_chronological');
    expect(qs.get('since')).toBe(String(Date.parse('2026-12-09T18:00:00Z') / 1000 - 60));
    expect(h.ingested.map((m) => m.text)).toEqual(['first', 'second']);
    expect(h.statuses.some(([, d]) => /Polling comments/.test(d))).toBe(true);
  });
});
