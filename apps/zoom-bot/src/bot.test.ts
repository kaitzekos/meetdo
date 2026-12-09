import { createHmac } from 'node:crypto';
import type { NormalizedChatMessage } from '@meetdo/shared';
import { normalizedChatMessageSchema } from '@meetdo/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mapSdkChat } from './chat.ts';
import { ConfigError, loadConfig } from './config.ts';
import { Forwarder } from './forwarder.ts';
import { renderPage } from './page.ts';
import { meetingSdkSignature } from './signature.ts';

describe('meeting sdk signature', () => {
  it('builds an HS256 JWT with the claims Zoom requires', () => {
    const now = 1_765_300_000_000;
    const jwt = meetingSdkSignature({
      sdkKey: 'key',
      sdkSecret: 'secret',
      meetingNumber: '81234567890',
      role: 0,
      nowMs: now,
    });
    const [h, p, s] = jwt.split('.');
    expect(JSON.parse(Buffer.from(h!, 'base64url').toString())).toEqual({
      alg: 'HS256',
      typ: 'JWT',
    });
    const iat = Math.floor(now / 1000) - 30;
    expect(JSON.parse(Buffer.from(p!, 'base64url').toString())).toEqual({
      appKey: 'key',
      mn: '81234567890',
      role: 0,
      iat,
      exp: iat + 7200,
      tokenExp: iat + 7200,
    });
    expect(s).toBe(createHmac('sha256', 'secret').update(`${h}.${p}`).digest('base64url'));
  });

  it('keeps the lifetime between 30 minutes and 48 hours', () => {
    const exp = (ttlSeconds: number) => {
      const payload = JSON.parse(
        Buffer.from(
          meetingSdkSignature({
            sdkKey: 'k',
            sdkSecret: 's',
            meetingNumber: '1',
            role: 0,
            nowMs: 0,
            ttlSeconds,
          }).split('.')[1]!,
          'base64url',
        ).toString(),
      );
      return payload.exp - payload.iat;
    };
    expect(exp(60)).toBe(1800);
    expect(exp(10 * 86400)).toBe(48 * 3600);
  });
});

describe('config', () => {
  const base = {
    MEETDO_URL: 'https://meetdo.example.com/',
    EVENT_ID: 'ev1',
    INGEST_TOKEN: 'tok',
    ZOOM_SDK_KEY: 'key',
    ZOOM_SDK_SECRET: 'secret',
    ZOOM_MEETING_NUMBER: '812 3456 7890',
  };

  it('reads env with defaults', () => {
    expect(loadConfig(base)).toMatchObject({
      meetdoUrl: 'https://meetdo.example.com',
      meetingNumber: '81234567890',
      passcode: '',
      botName: 'meetdo chat',
      headless: true,
    });
  });

  it('lists every problem at once', () => {
    expect(() =>
      loadConfig({ ZOOM_MEETING_NUMBER: 'abc', ZOOM_ZAK: 'z', ZOOM_OBF_TOKEN: 'o' }),
    ).toThrow(ConfigError);
    try {
      loadConfig({ ZOOM_MEETING_NUMBER: 'abc', ZOOM_ZAK: 'z', ZOOM_OBF_TOKEN: 'o' });
    } catch (err) {
      const msg = (err as Error).message;
      expect(msg).toContain('MEETDO_URL is required');
      expect(msg).toContain('ZOOM_MEETING_NUMBER must be');
      expect(msg).toContain('not both');
    }
  });
});

describe('sdk chat mapping', () => {
  const payload = {
    id: 'm1',
    message: 'Byron Lazine',
    sender: { name: 'Jane Doe', userId: 16778240 },
    receiver: { name: 'Everyone', userId: 0 },
    timestamp: 1765300000123,
  };

  it('maps a received message to the ingest shape', () => {
    const m = mapSdkChat(payload, { meetingNumber: '81234567890', selfUserId: 1 });
    expect(m).toEqual({
      connector: 'zoom-bot',
      platformMessageId: 'm1',
      senderId: '16778240',
      senderName: 'Jane Doe',
      text: 'Byron Lazine',
      sentAt: 1765300000123,
    });
    expect(normalizedChatMessageSchema.parse(m)).toEqual(m);
  });

  it('skips the bot itself and file-only messages, joins multi-part text, derives ids', () => {
    expect(mapSdkChat(payload, { meetingNumber: '1', selfUserId: 16778240 })).toBeNull();
    expect(
      mapSdkChat(
        { ...payload, message: undefined, file: { name: 'a.pdf', type: 'pdf' } },
        { meetingNumber: '1' },
      ),
    ).toBeNull();
    const m = mapSdkChat(
      { message: ['Jane', 'Doe'], sender: { name: 'X', userId: 5 }, timestamp: 1765300000 },
      { meetingNumber: '9' },
    );
    expect(m).toMatchObject({
      text: 'Jane\nDoe',
      sentAt: 1765300000000,
      platformMessageId: '9:5:1765300000000:Jane\nDoe',
    });
  });
});

describe('page', () => {
  it('escapes injected values and loads the pinned SDK', () => {
    const html = renderPage({
      sdkVersion: '6.10.5',
      signature: 's',
      meetingNumber: '1',
      password: '',
      userName: '</script><b>x',
    });
    expect(html).toContain('https://source.zoom.us/6.10.5/zoom-meeting-embedded-6.10.5.min.js');
    expect(html).not.toContain('</script><b>');
  });
});

describe('forwarder', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  const msg = (id: string): NormalizedChatMessage => ({
    connector: 'zoom-bot',
    platformMessageId: id,
    senderName: 'A',
    text: `t${id}`,
    sentAt: 1,
  });
  function setup(statuses: number[]) {
    const calls: { url: string; init: RequestInit }[] = [];
    const fetch = vi.fn(async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      const status = statuses.shift() ?? 200;
      if (status === 0) throw new Error('ECONNREFUSED');
      return new Response(status === 200 ? '{"accepted":1}' : 'nope', { status });
    });
    const onFatal = vi.fn();
    const f = new Forwarder({
      url: 'http://m/api/events/e/ingest',
      token: 'tok',
      fetch: fetch as unknown as typeof globalThis.fetch,
      onFatal,
    });
    const bodies = () =>
      calls.map((c) =>
        (
          JSON.parse(c.init.body as string) as { messages: { platformMessageId: string }[] }
        ).messages.map((m) => m.platformMessageId),
      );
    return { f, calls, bodies, onFatal };
  }

  it('batches within 500ms and dedupes by message id', async () => {
    const { f, calls, bodies } = setup([]);
    expect(f.push(msg('1'))).toBe(true);
    expect(f.push(msg('2'))).toBe(true);
    expect(f.push(msg('1'))).toBe(false);
    await vi.advanceTimersByTimeAsync(499);
    expect(calls).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(1);
    expect(bodies()).toEqual([['1', '2']]);
    expect(calls[0]!.init.headers).toMatchObject({ authorization: 'Bearer tok' });
    expect(f.forwarded).toBe(2);
    expect(f.push(msg('2'))).toBe(false);
  });

  it('retries with backoff and keeps messages that arrive meanwhile', async () => {
    const { f, bodies } = setup([0, 503]);
    f.push(msg('1'));
    await vi.advanceTimersByTimeAsync(500); // fails, retry in 1s
    f.push(msg('2'));
    await vi.advanceTimersByTimeAsync(1000); // 503, retry in 2s
    await vi.advanceTimersByTimeAsync(1999);
    expect(bodies()).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(1);
    expect(bodies()).toEqual([['1'], ['1', '2'], ['1', '2']]);
    expect(f.pending).toBe(0);
  });

  it('stops on a rejected token and drops invalid batches', async () => {
    const a = setup([401]);
    a.f.push(msg('1'));
    await vi.advanceTimersByTimeAsync(500);
    expect(a.onFatal).toHaveBeenCalledOnce();
    expect(a.f.push(msg('2'))).toBe(false);

    const b = setup([400]);
    b.f.push(msg('1'));
    await vi.advanceTimersByTimeAsync(500);
    expect(b.f.pending).toBe(0);
    expect(b.onFatal).not.toHaveBeenCalled();
  });

  it('flushes immediately on shutdown', async () => {
    const { f, bodies } = setup([]);
    f.push(msg('1'));
    await f.flush();
    expect(bodies()).toEqual([['1']]);
  });
});
