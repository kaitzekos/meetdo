import { afterEach, describe, expect, it, vi } from 'vitest';
import { backoffMs, delay, fit, secs, str } from './common';

afterEach(() => vi.useRealTimers());

describe('pull connector helpers', () => {
  it('backs off exponentially with 50-100% jitter, capped at a minute', () => {
    expect(backoffMs(0, () => 1)).toBe(1000);
    expect(backoffMs(0, () => 0)).toBe(500);
    expect(backoffMs(3, () => 1)).toBe(8000);
    expect(backoffMs(3, () => 0)).toBe(4000);
    expect(backoffMs(20, () => 1)).toBe(60_000);
    expect(backoffMs(20, () => 0)).toBe(30_000);
  });

  it('delay resolves on time or as soon as it is aborted', async () => {
    vi.useFakeTimers();
    const ac = new AbortController();
    let done = false;
    void delay(10_000, ac.signal).then(() => (done = true));
    await vi.advanceTimersByTimeAsync(9_999);
    expect(done).toBe(false);
    ac.abort();
    await vi.advanceTimersByTimeAsync(0);
    expect(done).toBe(true);
  });

  it('fits messages into ingest limits and drops empty text', () => {
    const m = fit({ connector: 'twitch', senderName: ' x'.repeat(300), text: ` ${'a'.repeat(2500)} `, sentAt: 1 });
    expect(m!.text).toHaveLength(2000);
    expect(m!.senderName.length).toBeLessThanOrEqual(200);
    expect(fit({ connector: 'twitch', senderName: 'x', text: '   ', sentAt: 1 })).toBeNull();
  });

  it('reads dashboard strings and formats waits', () => {
    expect(str('  a ')).toBe('a');
    expect(str('')).toBeUndefined();
    expect(str(42)).toBe('42');
    expect(secs(1500)).toBe('2s');
    expect(secs(15 * 60_000)).toBe('15 min');
  });
});
