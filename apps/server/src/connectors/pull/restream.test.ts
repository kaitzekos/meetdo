import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import frames from './__fixtures__/restream-frames.json';
import { fakeDeps, json, recordingSink } from './__fixtures__/fakes';
import { mapRestreamEvent, runRestream } from './restream';

describe('restream mapping', () => {
  it('namespaces senders by platform and only trusts native message ids', () => {
    expect(mapRestreamEvent(frames.twitchText, 0)).toEqual({
      connector: 'restream',
      platformMessageId: 'twitch:tw-msg-1',
      senderId: 'twitch:123456',
      senderName: 'Viewer_One',
      text: 'Hedy Lamarr',
      sentAt: 1765303510_000,
    });
    expect(mapRestreamEvent(frames.youtubeText, 0)).toMatchObject({ platformMessageId: 'youtube:yt-msg-1', senderId: 'youtube:UC_example' });
    // LinkedIn gives only a name: no stable id, no message id (the server falls back to a content hash).
    expect(mapRestreamEvent(frames.linkedinText, 0)).toEqual({
      connector: 'restream',
      platformMessageId: undefined,
      senderId: undefined,
      senderName: 'Viewer Three',
      text: 'Barbara Liskov',
      sentAt: 1765303512_000,
    });
    expect(mapRestreamEvent(frames.kickText, 0)).toMatchObject({ senderId: 'kick:98765', senderName: 'kickviewer' });
    expect(mapRestreamEvent(frames.botText, 0)).toBeNull();
    expect(mapRestreamEvent(frames.heartbeat, 0)).toBeNull();
  });
});

describe('restream session', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('connects with the access token and forwards chat', async () => {
    const { deps, sockets } = fakeDeps(() => json({}, 404));
    const s = recordingSink();
    runRestream({ accessToken: 'tok en' }, s.sink, deps);
    await vi.advanceTimersByTimeAsync(0);
    expect(sockets[0]!.url).toBe('wss://chat.api.restream.io/ws?accessToken=tok%20en');
    sockets[0]!.emit(frames.connectionInfo);
    expect(s.last()).toEqual({ status: 'connected', detail: 'Connected to Restream chat.' });
    sockets[0]!.emit(frames.connectionError);
    expect(s.last()?.detail).toBe('Connected to Restream, but YouTube reports: youtube_livechat_ended.');
    sockets[0]!.emit(frames.twitchText);
    sockets[0]!.emit(frames.botText);
    expect(s.messages.map((m) => m.text)).toEqual(['Hedy Lamarr']);
  });

  it('reconnects after 60 s without a heartbeat', async () => {
    const { deps, sockets } = fakeDeps(() => json({}, 404));
    const s = recordingSink();
    runRestream({ accessToken: 't' }, s.sink, deps);
    await vi.advanceTimersByTimeAsync(0);
    sockets[0]!.emit(frames.heartbeat);
    await vi.advanceTimersByTimeAsync(45_000);
    sockets[0]!.emit(frames.heartbeat);
    await vi.advanceTimersByTimeAsync(59_999);
    expect(sockets).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(s.last()?.detail).toContain('no heartbeat');
    expect(sockets[0]!.closedWith).toBe(1000);
    await vi.advanceTimersByTimeAsync(750);
    expect(sockets).toHaveLength(2);
  });

  it('hints at token expiry when connections keep closing without a refresh token', async () => {
    const { deps, sockets } = fakeDeps(() => json({}, 404));
    const s = recordingSink();
    runRestream({ accessToken: 'tok-xyz-123' }, s.sink, deps);
    await vi.advanceTimersByTimeAsync(0);
    sockets[0]!.serverClose(1006);
    await vi.advanceTimersByTimeAsync(1_000);
    sockets[1]!.serverClose(1006);
    expect(s.last()?.detail).toContain('access token may have expired');
    expect(JSON.stringify(s.statuses)).not.toContain('tok-xyz-123');
  });

  it('refreshes the token first, stores the rotated pair, and refreshes again after a failed connect', async () => {
    let n = 0;
    const { deps, sockets, calls } = fakeDeps(() => {
      n++;
      return json({ access_token: `access-${n}`, refresh_token: `refresh-${n}`, expires_in: 3600, token_type: 'Bearer' });
    });
    const s = recordingSink();
    runRestream({ accessToken: 'stale', refreshToken: 'refresh-0', clientId: 'id', clientSecret: 'secret' }, s.sink, deps);
    await vi.advanceTimersByTimeAsync(0);
    expect(calls[0]!.url).toBe('https://api.restream.io/oauth/token');
    expect(String(calls[0]!.init!.body)).toBe('grant_type=refresh_token&refresh_token=refresh-0');
    expect((calls[0]!.init!.headers as Record<string, string>).Authorization).toBe(`Basic ${Buffer.from('id:secret').toString('base64')}`);
    expect(s.saved).toEqual([{ accessToken: 'access-1', refreshToken: 'refresh-1' }]);
    expect(sockets[0]!.url).toContain('accessToken=access-1');

    sockets[0]!.serverClose(1006); // closed before any message: renew and retry
    await vi.advanceTimersByTimeAsync(750);
    expect(String(calls[1]!.init!.body)).toContain('refresh_token=refresh-1');
    expect(sockets[1]!.url).toContain('accessToken=access-2');
  });

  it('stops when the refresh token is rejected', async () => {
    const { deps, sockets } = fakeDeps(() => json({ error: 'invalid_grant' }, 400));
    const s = recordingSink();
    runRestream({ refreshToken: 'r', clientId: 'id', clientSecret: 'secret' }, s.sink, deps);
    await vi.advanceTimersByTimeAsync(120_000);
    expect(sockets).toHaveLength(0);
    expect(s.statuses).toEqual([{ status: 'error', detail: expect.stringContaining('rejected the refresh token') }]);
  });
});
