import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import frames from './__fixtures__/twitch-frames.json';
import { fakeDeps, json, recordingSink } from './__fixtures__/fakes';
import { mapTwitchNotification, runTwitch, TWITCH_WS_URL } from './twitch';

const cfg = { clientId: 'cid', userAccessToken: 'user-token', broadcasterLogin: 'Streamer' };

function twitchApi(overrides: { validate?: () => Response; subscribe?: () => Response } = {}) {
  const subs: unknown[] = [];
  const env = fakeDeps((url, init) => {
    if (url.includes('oauth2/validate'))
      return overrides.validate?.() ?? json({ client_id: 'cid', login: 'mybot', scopes: ['user:read:chat'], user_id: '2914196', expires_in: 5000 });
    if (url.includes('/helix/users')) return json({ data: [{ id: '1971641', login: 'streamer' }] });
    if (url.includes('/eventsub/subscriptions')) {
      subs.push(JSON.parse(String(init?.body)));
      return overrides.subscribe?.() ?? json({ data: [{ id: 'sub-1', status: 'enabled' }] }, 202);
    }
    return json({}, 404);
  });
  return { ...env, subs };
}

describe('twitch mapping', () => {
  it('maps channel.chat.message notifications using the frame timestamp', () => {
    expect(mapTwitchNotification(frames.notification, 0)).toEqual({
      connector: 'twitch',
      platformMessageId: 'cc106a89-1814-919d-454c-f4f2f970aae7',
      senderId: '4145994',
      senderName: 'Viewer32',
      text: 'Katherine Johnson',
      sentAt: Date.parse('2026-12-09T19:23:10.123Z'),
    });
    expect(mapTwitchNotification(frames.keepalive, 0)).toBeNull();
  });
});

describe('twitch eventsub session', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('subscribes after the welcome and forwards chat', async () => {
    const t = twitchApi();
    const s = recordingSink();
    runTwitch(cfg, s.sink, t.deps);
    await vi.advanceTimersByTimeAsync(0);
    expect(t.sockets[0]!.url).toBe(TWITCH_WS_URL);
    expect(t.calls[1]!.url).toContain('/helix/users?login=streamer');

    t.sockets[0]!.emit(frames.welcome);
    await vi.advanceTimersByTimeAsync(0);
    expect(t.subs).toEqual([
      {
        type: 'channel.chat.message',
        version: '1',
        condition: { broadcaster_user_id: '1971641', user_id: '2914196' },
        transport: { method: 'websocket', session_id: 'AQoQILE98gtqShGmLD7AM6yJThAB' },
      },
    ]);
    expect(s.last()).toEqual({ status: 'connected', detail: 'Listening to Twitch chat for streamer.' });

    t.sockets[0]!.emit(frames.notification);
    expect(s.messages.map((m) => m.text)).toEqual(['Katherine Johnson']);
  });

  it('moves to the reconnect URL without resubscribing and retires the old socket after the new welcome', async () => {
    const t = twitchApi();
    runTwitch(cfg, recordingSink().sink, t.deps);
    await vi.advanceTimersByTimeAsync(0);
    t.sockets[0]!.emit(frames.welcome);
    await vi.advanceTimersByTimeAsync(0);

    t.sockets[0]!.emit(frames.reconnect);
    expect(t.sockets[1]!.url).toBe('wss://eventsub.wss.twitch.tv?reconnect-token=abc');
    expect(t.sockets[0]!.closedWith).toBeNull(); // still open until the new welcome
    t.sockets[1]!.emit(frames.welcome);
    await vi.advanceTimersByTimeAsync(0);
    expect(t.sockets[0]!.closedWith).toBe(1000);
    expect(t.subs).toHaveLength(1);
  });

  it('reconnects with backoff when the socket drops or keepalives stop', async () => {
    const t = twitchApi();
    const s = recordingSink();
    runTwitch(cfg, s.sink, t.deps);
    await vi.advanceTimersByTimeAsync(0);
    t.sockets[0]!.emit(frames.welcome);
    await vi.advanceTimersByTimeAsync(0);

    t.sockets[0]!.serverClose(4005);
    expect(s.last()).toEqual({ status: 'error', detail: 'Twitch connection closed (code 4005); reconnecting in 1s.' });
    await vi.advanceTimersByTimeAsync(750);
    expect(t.sockets).toHaveLength(2);
    t.sockets[1]!.emit(frames.welcome);
    await vi.advanceTimersByTimeAsync(0);
    expect(t.subs).toHaveLength(2);
    expect(s.last()?.status).toBe('connected');

    // No keepalive within 30 s (+5 s grace): treat the connection as lost.
    await vi.advanceTimersByTimeAsync(35_000);
    expect(t.sockets[1]!.closedWith).toBe(1000);
    expect(s.last()?.detail).toContain('no keepalive');
    await vi.advanceTimersByTimeAsync(750);
    expect(t.sockets).toHaveLength(3);
  });

  it('stops with a clear message on revocation', async () => {
    const t = twitchApi();
    const s = recordingSink();
    runTwitch(cfg, s.sink, t.deps);
    await vi.advanceTimersByTimeAsync(0);
    t.sockets[0]!.emit(frames.welcome);
    await vi.advanceTimersByTimeAsync(0);
    t.sockets[0]!.emit(frames.revocation);
    expect(s.last()).toMatchObject({ status: 'error', detail: expect.stringContaining('revoked') });
    await vi.advanceTimersByTimeAsync(120_000);
    expect(t.sockets).toHaveLength(1);
  });

  it('reports an expired token without retrying', async () => {
    const t = twitchApi({ validate: () => json({ status: 401, message: 'invalid access token' }, 401) });
    const s = recordingSink();
    runTwitch(cfg, s.sink, t.deps);
    await vi.advanceTimersByTimeAsync(120_000);
    expect(t.sockets).toHaveLength(0);
    expect(s.statuses).toEqual([{ status: 'error', detail: expect.stringContaining('expired or revoked') }]);
    expect(JSON.stringify(s.statuses)).not.toContain('user-token');
  });

  it('turns a token that expires mid-stream into an error on the hourly check', async () => {
    let valid = true;
    const t = twitchApi({ validate: () => (valid ? json({ client_id: 'cid', scopes: ['user:read:chat'], user_id: '2914196' }) : json({}, 401)) });
    const s = recordingSink();
    runTwitch(cfg, s.sink, t.deps);
    await vi.advanceTimersByTimeAsync(0);
    t.sockets[0]!.emit(frames.welcome);
    await vi.advanceTimersByTimeAsync(0);
    valid = false;
    for (let i = 0; i < 125; i++) {
      t.sockets[0]!.emit(frames.keepalive);
      await vi.advanceTimersByTimeAsync(30_000);
    }
    expect(s.last()).toMatchObject({ status: 'error', detail: expect.stringContaining('expired or revoked') });
    expect(t.sockets[0]!.closedWith).toBe(1000);
  });

  it('rejects tokens without the chat scope', async () => {
    const t = twitchApi({ validate: () => json({ client_id: 'cid', scopes: [], user_id: '1' }) });
    const s = recordingSink();
    runTwitch(cfg, s.sink, t.deps);
    await vi.advanceTimersByTimeAsync(0);
    expect(s.last()?.detail).toContain('user:read:chat');
  });
});
