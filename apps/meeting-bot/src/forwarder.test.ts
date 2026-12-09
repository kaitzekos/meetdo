import type { NormalizedChatMessage } from '@meetdo/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Forwarder } from './forwarder.ts';

describe('forwarder', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  const msg = (id: string): NormalizedChatMessage => ({
    connector: 'meeting-bot',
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
