import { describe, expect, it } from 'vitest';
import {
  MAX_BATCH,
  addToQueue,
  dropBatch,
  markSent,
  outcome,
  parseIngestUrl,
  retryDelay,
  takeBatch,
} from '../src/queue.js';

const msg = (n, extra = {}) => ({
  connector: 'extension',
  platformMessageId: `zoom:${n}`,
  senderName: 'Ann',
  text: `line ${n}`,
  sentAt: 1000 + n,
  ...extra,
});
const empty = { queue: [], acked: [] };

describe('parseIngestUrl', () => {
  it('reads the origin and event id from the dashboard URL', () => {
    expect(parseIngestUrl(' https://meetdo.example.com/api/events/ev_123/ingest ')).toEqual({
      origin: 'https://meetdo.example.com',
      eventId: 'ev_123',
      ingestUrl: 'https://meetdo.example.com/api/events/ev_123/ingest',
    });
  });

  it('keeps a path prefix and a port', () => {
    expect(parseIngestUrl('http://localhost:3000/meetdo/api/events/abc/ingest/')?.ingestUrl).toBe(
      'http://localhost:3000/meetdo/api/events/abc/ingest',
    );
  });

  it('rejects anything else', () => {
    expect(parseIngestUrl('meetdo.example.com/api/events/x/ingest')).toBeNull();
    expect(parseIngestUrl('https://meetdo.example.com/e/x')).toBeNull();
    expect(parseIngestUrl('ftp://meetdo.example.com/api/events/x/ingest')).toBeNull();
  });
});

describe('send queue', () => {
  it('adds new messages and drops duplicates, acknowledged ones and invalid ones', () => {
    const state = { queue: [msg(1)], acked: ['zoom:0'] };
    const next = addToQueue(state, [
      msg(0),
      msg(1),
      msg(2),
      msg(2),
      msg(3, { text: '' }),
      msg(4, { connector: 'zoom-bot' }),
    ]);
    expect(next.queue.map((m) => m.platformMessageId)).toEqual(['zoom:1', 'zoom:2']);
  });

  it('sends the oldest messages first, at most 200 per batch', () => {
    const queue = Array.from({ length: 450 }, (_, i) => msg(i));
    const batch = takeBatch(queue);
    expect(MAX_BATCH).toBe(200);
    expect(batch).toHaveLength(200);
    expect(batch[0].platformMessageId).toBe('zoom:0');
  });

  it('never queues an acknowledged message again', () => {
    let state = addToQueue(empty, [msg(1), msg(2), msg(3)]);
    const batch = takeBatch(state.queue, 2);
    state = markSent(state, batch);
    expect(state.queue.map((m) => m.platformMessageId)).toEqual(['zoom:3']);
    expect(state.acked).toEqual(['zoom:1', 'zoom:2']);
    state = addToQueue(state, [msg(1), msg(2), msg(4)]);
    expect(state.queue.map((m) => m.platformMessageId)).toEqual(['zoom:3', 'zoom:4']);
  });

  it('remembers at most the last 5000 acknowledged ids', () => {
    const state = markSent(
      { queue: [], acked: Array.from({ length: 4999 }, (_, i) => `old:${i}`) },
      [msg(1), msg(2)],
    );
    expect(state.acked).toHaveLength(5000);
    expect(state.acked.at(-1)).toBe('zoom:2');
  });

  it('drops a rejected batch without acknowledging it', () => {
    const state = dropBatch({ queue: [msg(1), msg(2)], acked: [] }, [msg(1)]);
    expect(state).toEqual({ queue: [msg(2)], acked: [] });
  });
});

describe('retry and status handling', () => {
  it('backs off exponentially up to a minute', () => {
    const none = () => 0;
    expect([1, 2, 3, 4, 10].map((a) => retryDelay(a, none))).toEqual([
      1000, 2000, 4000, 8000, 60_000,
    ]);
    expect(retryDelay(1, () => 0.999)).toBeLessThanOrEqual(1200);
  });

  it('classifies ingest responses', () => {
    expect(outcome(200)).toBe('sent');
    expect(outcome(401)).toBe('unpaired');
    expect(outcome(404)).toBe('unpaired');
    expect(outcome(400)).toBe('invalid');
    expect(outcome(429)).toBe('retry');
    expect(outcome(503)).toBe('retry');
  });
});
