import { createHmac } from 'node:crypto';
import Fastify from 'fastify';
import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { rawMessages } from '../db/schema';
import { createEvent } from '../events/service';
import { testContext } from '../test/helpers';
import { createConnector, getConnector } from './service';
import {
  isZoomRtmsUrl,
  mapRtmsChat,
  parseRtmsStarted,
  parseRtmsStopped,
  rtmsSignature,
  startRtmsStream,
  type RtmsStart,
} from './zoomRtms';
import { registerZoomRtmsHook } from './zoomRtmsHook';

/** Stand-in for the global WebSocket: records sends, lets the test push frames. */
class FakeSocket {
  sent: Record<string, unknown>[] = [];
  closed = false;
  private handlers: Record<string, ((ev: { data?: unknown }) => void)[]> = {};
  constructor(public url: string) {}
  addEventListener(type: string, fn: (ev: { data?: unknown }) => void) {
    (this.handlers[type] ??= []).push(fn);
  }
  send(data: string) {
    this.sent.push(JSON.parse(data));
  }
  close() {
    this.closed = true;
  }
  emit(type: string, data?: unknown) {
    for (const fn of this.handlers[type] ?? [])
      fn({ data: data === undefined ? undefined : JSON.stringify(data) });
  }
}

// Sample frames shaped like the examples in Zoom's RTMS docs.
const chatFrame = (over: Record<string, unknown> = {}) => ({
  msg_type: 18,
  content: {
    timestamp: 1735689600123,
    chat_session: { type: 1 },
    operation_type: 1,
    message_id: 'msg-123',
    data: 'Byron Lazine',
    sender: { user_id: 16778240, user_name: 'Ada' },
    ...over,
  },
});
const started = {
  event: 'meeting.rtms_started',
  event_ts: 1,
  payload: {
    meeting_uuid: 'uuid==',
    rtms_stream_id: 'stream-1',
    server_urls: 'wss://rtms.zoom.us/signal',
  },
};

describe('zoom rtms mapping', () => {
  it('signs client_id,uuid,stream_id with the client secret', () => {
    expect(rtmsSignature('cid', 'secret', 'uuid==', 'stream-1')).toBe(
      createHmac('sha256', 'secret').update('cid,uuid==,stream-1').digest('hex'),
    );
  });

  it('reads rtms_started for meetings and webinars, and rtms_stopped', () => {
    expect(parseRtmsStarted(started)).toEqual({
      idField: 'meeting_uuid',
      uuid: 'uuid==',
      streamId: 'stream-1',
      serverUrl: 'wss://rtms.zoom.us/signal',
    });
    expect(
      parseRtmsStarted({
        event: 'webinar.rtms_started',
        payload: { webinar_uuid: 'w==', rtms_stream_id: 's', server_urls: 'wss://a, wss://b' },
      }),
    ).toMatchObject({ idField: 'webinar_uuid', uuid: 'w==', serverUrl: 'wss://a' });
    expect(
      parseRtmsStarted({ event: 'meeting.rtms_started', payload: { meeting_uuid: 'u' } }),
    ).toBeNull();
    expect(
      parseRtmsStopped({ event: 'webinar.rtms_stopped', payload: { rtms_stream_id: 's' } }),
    ).toBe('s');
    expect(parseRtmsStopped(started)).toBeNull();
  });

  it('maps new Everyone chat messages', () => {
    expect(mapRtmsChat(chatFrame())).toEqual({
      connector: 'zoom-rtms',
      platformMessageId: 'msg-123',
      senderId: '16778240',
      senderName: 'Ada',
      text: 'Byron Lazine',
      sentAt: 1735689600123,
    });
    expect(mapRtmsChat(chatFrame({ data: '{"text":"Jane Doe"}' }))?.text).toBe('Jane Doe');
  });

  it('ignores edits, deletes, reactions, non-public chat and other frames', () => {
    expect(mapRtmsChat(chatFrame({ operation_type: 3 }))).toBeNull();
    expect(mapRtmsChat(chatFrame({ operation_type: 2 }))).toBeNull();
    expect(mapRtmsChat(chatFrame({ chat_session: { type: 4 } }))).toBeNull();
    expect(mapRtmsChat(chatFrame({ data: '  ' }))).toBeNull();
    expect(mapRtmsChat({ msg_type: 17, content: { data: 'transcript' } })).toBeNull();
  });

  it('only accepts wss addresses on Zoom hosts', () => {
    expect(isZoomRtmsUrl('wss://zoomsjc144-195-19-220rtms.zoom.us/signal')).toBe(true);
    expect(isZoomRtmsUrl('wss://rtms.zoomgov.com')).toBe(true);
    for (const bad of ['ws://rtms.zoom.us', 'wss://127.0.0.1:39555/x', 'wss://zoom.us.evil.com', 'wss://evilzoom.us', 'https://rtms.zoom.us', 'nonsense'])
      expect(isZoomRtmsUrl(bad), bad).toBe(false);
  });
});

describe('zoom rtms stream', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  const start: RtmsStart = {
    idField: 'webinar_uuid',
    uuid: 'w==',
    streamId: 'stream-1',
    serverUrl: 'wss://signal.rtms.zoom.us',
  };
  function setup(maxRetries = 2) {
    const sockets: FakeSocket[] = [];
    const events: string[] = [];
    const messages: unknown[] = [];
    const handle = startRtmsStream({
      clientId: 'cid',
      clientSecret: 'secret',
      start,
      maxRetries,
      connect: (url) => {
        const s = new FakeSocket(url);
        sockets.push(s);
        return s as unknown as WebSocket;
      },
      onMessage: (m) => messages.push(m),
      onStatus: (s, d) => events.push(`${s}: ${d}`),
      onEnd: (r) => events.push(`end: ${r}`),
    });
    /** Runs both handshakes on the latest socket pair. */
    const handshake = () => {
      const signal = sockets.at(-1)!;
      signal.emit('open');
      signal.emit('message', {
        msg_type: 2,
        status_code: 0,
        media_server: { server_urls: { all: 'wss://media.rtms.zoom.us' } },
      });
      const media = sockets.at(-1)!;
      media.emit('open');
      media.emit('message', { msg_type: 4, status_code: 0 });
      return { signal, media };
    };
    return { sockets, events, messages, handle, handshake };
  }

  it('handshakes, subscribes to chat, answers keep-alives and forwards chat', () => {
    const { sockets, events, messages, handshake } = setup();
    const { signal, media } = handshake();
    const sig = rtmsSignature('cid', 'secret', 'w==', 'stream-1');
    expect(sockets.map((s) => s.url)).toEqual(['wss://signal.rtms.zoom.us', 'wss://media.rtms.zoom.us']);
    expect(signal.sent[0]).toMatchObject({
      msg_type: 1,
      webinar_uuid: 'w==',
      rtms_stream_id: 'stream-1',
      signature: sig,
    });
    expect(media.sent[0]).toMatchObject({
      msg_type: 3,
      media_type: 16,
      webinar_uuid: 'w==',
      signature: sig,
    });
    expect(signal.sent[1]).toEqual({ msg_type: 7, rtms_stream_id: 'stream-1' });
    expect(events[0]).toMatch(/^connected/);

    signal.emit('message', { msg_type: 12, timestamp: 42 });
    media.emit('message', { msg_type: 12, timestamp: 43 });
    expect(signal.sent.at(-1)).toEqual({ msg_type: 13, timestamp: 42 });
    expect(media.sent.at(-1)).toEqual({ msg_type: 13, timestamp: 43 });

    media.emit('message', chatFrame());
    media.emit('message', chatFrame({ operation_type: 4 }));
    expect(messages).toHaveLength(1);
  });

  it('ends when Zoom terminates the stream or the caller stops it', () => {
    const a = setup();
    const { signal, media } = a.handshake();
    signal.emit('message', { msg_type: 8, state: 4, reason: 6 });
    expect(a.events.at(-1)).toBe('end: Zoom ended the stream (reason 6)');
    expect(signal.closed && media.closed).toBe(true);

    const b = setup();
    b.handshake();
    b.handle.stop('Zoom stopped RTMS');
    b.handle.stop('again');
    expect(b.events.filter((e) => e.startsWith('end'))).toEqual(['end: Zoom stopped RTMS']);
  });

  it('reconnects with backoff after a drop or silence, then gives up', () => {
    const { sockets, events, handshake } = setup(2);
    const { media } = handshake();
    media.emit('close');
    expect(events.at(-1)).toMatch(/^reconnecting: Media connection closed/);
    vi.advanceTimersByTime(1000);
    expect(sockets).toHaveLength(3);
    // No keep-alives at all: the silence watchdog drops the connection.
    vi.advanceTimersByTime(65_000);
    expect(events.at(-1)).toMatch(/^reconnecting: No keep-alive from Zoom\. Reconnecting \(2\/2\)/);
    vi.advanceTimersByTime(2000);
    sockets.at(-1)!.emit('error');
    expect(events.slice(-2)).toEqual([
      'error: Signaling connection error',
      'end: Signaling connection error',
    ]);
  });

  it('does not retry a rejected signature', () => {
    const { sockets, events } = setup();
    sockets[0]!.emit('message', { msg_type: 2, status_code: 3, reason: 'invalid signature' });
    expect(events).toEqual([
      'error: Signaling handshake failed: invalid signature',
      'end: Signaling handshake failed: invalid signature',
    ]);
  });
});

describe('zoom rtms webhook route', () => {
  const secret = 'whsec';
  const sign = (ts: string, body: string) =>
    `v0=${createHmac('sha256', secret).update(`v0:${ts}:${body}`).digest('hex')}`;

  async function setup() {
    const { ctx } = testContext(Date.now());
    const event = createEvent(ctx, 'Test');
    const { connector } = createConnector(ctx, event.id, 'zoom-rtms', '', {
      clientId: 'cid',
      clientSecret: 'csec',
      secretToken: secret,
    });
    const sockets: FakeSocket[] = [];
    const app = Fastify();
    registerZoomRtmsHook(app, ctx, (url) => {
      const s = new FakeSocket(url);
      sockets.push(s);
      return s as unknown as WebSocket;
    });
    const post = (json: unknown, sig?: string) => {
      const body = JSON.stringify(json);
      const ts = String(Math.floor(Date.now() / 1000));
      return app.inject({
        method: 'POST',
        url: `/hooks/zoom-rtms/${connector.id}`,
        headers: {
          'content-type': 'application/json',
          'x-zm-request-timestamp': ts,
          'x-zm-signature': sig ?? sign(ts, body),
        },
        payload: body,
      });
    };
    return { ctx, event, connector, sockets, post };
  }

  it('answers url validation and rejects bad signatures', async () => {
    const { post } = await setup();
    const ok = await post({ event: 'endpoint.url_validation', payload: { plainToken: 'abc' } });
    expect(ok.json()).toEqual({
      plainToken: 'abc',
      encryptedToken: createHmac('sha256', secret).update('abc').digest('hex'),
    });
    const bad = await post(
      { event: 'endpoint.url_validation', payload: { plainToken: 'abc' } },
      'v0=nope',
    );
    expect(bad.statusCode).toBe(401);
  });

  it('starts a stream on rtms_started, ingests chat and stops on rtms_stopped', async () => {
    const { ctx, event, connector, sockets, post } = await setup();
    expect((await post(started)).statusCode).toBe(200);
    await post(started); // Zoom retry: no second stream.
    expect(sockets).toHaveLength(1);
    sockets[0]!.emit('message', {
      msg_type: 2,
      status_code: 0,
      media_server: { server_urls: { all: 'wss://media.rtms.zoom.us' } },
    });
    sockets[1]!.emit('message', { msg_type: 4, status_code: 0 });
    sockets[1]!.emit('message', chatFrame());
    const rows = ctx.db.select().from(rawMessages).where(eq(rawMessages.eventId, event.id)).all();
    expect(rows.map((r) => [r.connector, r.senderName, r.text])).toEqual([
      ['zoom-rtms', 'Ada', 'Byron Lazine'],
    ]);
    expect(getConnector(ctx, connector.id)?.status).toBe('receiving');

    await post({ event: 'meeting.rtms_stopped', payload: { rtms_stream_id: 'stream-1' } });
    expect(sockets.every((s) => s.closed)).toBe(true);
    expect(getConnector(ctx, connector.id)).toMatchObject({
      status: 'idle',
      statusDetail: 'RTMS ended: Zoom stopped RTMS',
    });
  });
});
