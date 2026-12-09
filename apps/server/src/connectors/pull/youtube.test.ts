import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import page from './__fixtures__/youtube-messages.json';
import { fakeDeps, json, recordingSink } from './__fixtures__/fakes';
import { classifyYouTubeError, mapYouTubeMessage, parseVideoId, runYouTube } from './youtube';

const googleError = (code: number, reason: string, message = 'x') => ({ error: { code, message, errors: [{ reason, message, domain: 'youtube' }] } });
const video = (details: Record<string, unknown>) => ({ items: [{ id: 'dQw4w9WgXcQ', liveStreamingDetails: details }] });

describe('youtube mapping', () => {
  it('parses video ids from ids and links', () => {
    expect(parseVideoId('dQw4w9WgXcQ')).toBe('dQw4w9WgXcQ');
    expect(parseVideoId('https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=10')).toBe('dQw4w9WgXcQ');
    expect(parseVideoId('https://youtu.be/dQw4w9WgXcQ?si=abc')).toBe('dQw4w9WgXcQ');
    expect(parseVideoId('youtube.com/live/dQw4w9WgXcQ')).toBe('dQw4w9WgXcQ');
    expect(parseVideoId('not a video')).toBeUndefined();
  });

  it('maps text and super chat messages, skipping events without viewer text', () => {
    const mapped = page.items.map((i) => mapYouTubeMessage(i, 0)).filter((m) => m !== null);
    expect(mapped).toEqual([
      {
        connector: 'youtube',
        platformMessageId: 'LCC.msg-1',
        senderId: 'UCviewer1',
        senderName: 'Viewer One',
        text: 'I nominate Ada Lovelace',
        sentAt: Date.parse('2026-12-09T18:02:11.123Z'),
      },
      expect.objectContaining({ platformMessageId: 'LCC.msg-2', senderId: 'UCviewer2', text: 'Grace Hopper!' }),
    ]);
  });

  it('classifies API errors into operator actions', () => {
    expect(classifyYouTubeError(403, googleError(403, 'quotaExceeded'))).toMatchObject({ kind: 'retry', waitMs: 15 * 60_000 });
    expect(classifyYouTubeError(403, googleError(403, 'liveChatEnded'))).toMatchObject({ kind: 'stop', status: 'quiet' });
    expect(classifyYouTubeError(404, googleError(404, 'liveChatNotFound'))).toEqual({ kind: 'reresolve' });
    expect(classifyYouTubeError(400, googleError(400, 'badRequest', 'API key not valid. Please pass a valid API key.'))).toMatchObject({
      kind: 'stop',
      detail: expect.stringContaining('API key'),
    });
    expect(classifyYouTubeError(503, {})).toMatchObject({ kind: 'retry', waitMs: null });
  });
});

describe('youtube polling', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('resolves the chat from the video, then polls with the page token and the quota floor', async () => {
    const pages: string[] = [];
    const { deps, calls } = fakeDeps((url) => {
      const u = new URL(url);
      if (u.pathname.endsWith('/videos')) return json(video({ activeLiveChatId: 'chat-1' }));
      pages.push(u.searchParams.get('pageToken') ?? '(first)');
      return json(pages.length === 1 ? page : { items: [], nextPageToken: 'GO7m-page-3', pollingIntervalMillis: 1000 });
    });
    const s = recordingSink();
    const h = runYouTube({ apiKey: 'k', videoId: 'https://youtu.be/dQw4w9WgXcQ' }, s.sink, deps);
    await vi.advanceTimersByTimeAsync(0);
    expect(calls[0]!.url).toContain('/videos?part=liveStreamingDetails&id=dQw4w9WgXcQ');
    expect(s.messages.map((m) => m.text)).toEqual(['I nominate Ada Lovelace', 'Grace Hopper!']);
    expect(s.last()).toEqual({ status: 'connected', detail: 'Reading YouTube live chat.' });

    // pollingIntervalMillis is 2000 but the default floor is 5 s.
    await vi.advanceTimersByTimeAsync(4_999);
    expect(pages).toEqual(['(first)']);
    await vi.advanceTimersByTimeAsync(1);
    expect(pages).toEqual(['(first)', 'GO7m-page-2']);
    h.stop();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(pages).toHaveLength(2);
  });

  it('waits for the stream to go live', async () => {
    let live = false;
    const { deps } = fakeDeps((url) =>
      url.includes('/videos') ? json(video(live ? { activeLiveChatId: 'chat-1' } : { scheduledStartTime: 'later' })) : json({ items: [] }),
    );
    const s = recordingSink();
    runYouTube({ apiKey: 'k', videoId: 'dQw4w9WgXcQ' }, s.sink, deps);
    await vi.advanceTimersByTimeAsync(0);
    expect(s.last()).toMatchObject({ status: 'quiet', detail: expect.stringContaining('Waiting for the stream') });
    live = true;
    await vi.advanceTimersByTimeAsync(60_001);
    expect(s.last()?.status).toBe('connected');
  });

  it('backs off for 15 minutes when the quota runs out, then recovers', async () => {
    let quota = true;
    const { deps, calls } = fakeDeps(() => (quota ? json(googleError(403, 'quotaExceeded'), 403) : json({ items: [] })));
    const s = recordingSink();
    runYouTube({ apiKey: 'k', liveChatId: 'chat-1' }, s.sink, deps);
    await vi.advanceTimersByTimeAsync(0);
    expect(s.last()).toEqual({
      status: 'error',
      detail: 'YouTube quota exceeded; retrying in 15 min. The daily quota resets at midnight Pacific time.',
    });
    quota = false;
    await vi.advanceTimersByTimeAsync(14 * 60_000);
    expect(calls).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(calls).toHaveLength(2);
    expect(s.last()?.status).toBe('connected');
  });

  it('stops when the chat ends and never puts the key in a status', async () => {
    const { deps, calls } = fakeDeps(() => json(googleError(403, 'liveChatEnded'), 403));
    const s = recordingSink();
    runYouTube({ apiKey: 'secret-key', liveChatId: 'chat-1' }, s.sink, deps);
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    expect(calls).toHaveLength(1);
    expect(s.last()).toEqual({ status: 'quiet', detail: 'The YouTube live chat has ended.' });
    expect(JSON.stringify(s.statuses)).not.toContain('secret-key');
  });

  it('uses a bearer token instead of the key when an OAuth token is set', async () => {
    const { deps, calls } = fakeDeps(() => json({ items: [] }));
    runYouTube({ oauthToken: 'ya29.token', liveChatId: 'chat-1' }, recordingSink().sink, deps);
    await vi.advanceTimersByTimeAsync(0);
    expect(calls[0]!.url).not.toContain('key=');
    expect((calls[0]!.init!.headers as Record<string, string>).Authorization).toBe('Bearer ya29.token');
  });

  it('retries network failures with backoff', async () => {
    let fail = true;
    const { deps, calls } = fakeDeps(() => {
      if (fail) throw new TypeError('fetch failed');
      return json({ items: [] });
    });
    const s = recordingSink();
    runYouTube({ apiKey: 'k', liveChatId: 'chat-1' }, s.sink, deps);
    await vi.advanceTimersByTimeAsync(0);
    expect(s.last()).toEqual({ status: 'error', detail: "Can't reach YouTube (fetch failed); retrying in 1s." });
    fail = false;
    await vi.advanceTimersByTimeAsync(750);
    expect(calls).toHaveLength(2);
    expect(s.last()?.status).toBe('connected');
  });
});
