import { describe, expect, it } from 'vitest';
import { fakeDeps, json } from './__fixtures__/fakes';
import { checkDiscord } from './discord';
import { checkRestream } from './restream';
import { checkTwitch } from './twitch';
import { checkYouTube } from './youtube';

describe('youtube check', () => {
  const cfg = { apiKey: 'k', videoId: 'dQw4w9WgXcQ' };

  it('explains missing details without calling YouTube', async () => {
    const { deps, calls } = fakeDeps(() => json({}));
    expect(await checkYouTube({ videoId: 'dQw4w9WgXcQ' }, deps)).toEqual({
      ok: false,
      detail: expect.stringMatching(/API key/),
    });
    expect(await checkYouTube({ apiKey: 'k', videoId: 'not a link' }, deps)).toEqual({
      ok: false,
      detail: expect.stringMatching(/not a YouTube video/),
    });
    expect(calls).toHaveLength(0);
  });

  it('tells live, not-yet-live, ended and missing streams apart', async () => {
    const answer = (item: unknown) => fakeDeps(() => json({ items: item ? [item] : [] })).deps;
    expect(
      (await checkYouTube(cfg, answer({ liveStreamingDetails: { activeLiveChatId: 'chat' } }))).ok,
    ).toBe(true);
    expect(await checkYouTube(cfg, answer({ liveStreamingDetails: {} }))).toEqual({
      ok: true,
      detail: expect.stringMatching(/not live yet/),
    });
    expect(
      await checkYouTube(cfg, answer({ liveStreamingDetails: { actualEndTime: 'x' } })),
    ).toEqual({ ok: false, detail: expect.stringMatching(/ended/) });
    expect(await checkYouTube(cfg, answer(null))).toEqual({
      ok: false,
      detail: expect.stringMatching(/No YouTube video/),
    });
  });

  it('reports a rejected key and an unreachable API', async () => {
    const bad = fakeDeps(() =>
      json({ error: { message: 'API key not valid', errors: [{ reason: 'badRequest' }] } }, 400),
    );
    expect(await checkYouTube(cfg, bad.deps)).toEqual({
      ok: false,
      detail: expect.stringMatching(/rejected the API key/),
    });
    const down = fakeDeps(() => {
      throw new Error('ECONNREFUSED');
    });
    expect(await checkYouTube(cfg, down.deps)).toEqual({
      ok: false,
      detail: expect.stringMatching(/Can't reach YouTube/),
    });
  });
});

describe('twitch check', () => {
  const cfg = { clientId: 'cid', userAccessToken: 'tok', broadcasterLogin: '@Streamer' };

  it('validates the token and finds the channel without subscribing', async () => {
    const { deps, calls } = fakeDeps((url) =>
      url.includes('validate')
        ? json({ client_id: 'cid', user_id: 'u1', scopes: ['user:read:chat'] })
        : json({ data: [{ id: 'b1', login: 'streamer' }] }),
    );
    expect(await checkTwitch(cfg, deps)).toEqual({
      ok: true,
      detail: expect.stringMatching(/streamer/),
    });
    expect(calls.some((c) => c.url.includes('eventsub'))).toBe(false);
  });

  it('names the missing scope and an unknown channel', async () => {
    const noScope = fakeDeps(() => json({ client_id: 'cid', user_id: 'u1', scopes: [] }));
    expect(await checkTwitch(cfg, noScope.deps)).toEqual({
      ok: false,
      detail: expect.stringMatching(/user:read:chat/),
    });
    const noChannel = fakeDeps((url) =>
      url.includes('validate')
        ? json({ client_id: 'cid', user_id: 'u1', scopes: ['user:read:chat'] })
        : json({ data: [] }),
    );
    expect(await checkTwitch(cfg, noChannel.deps)).toEqual({
      ok: false,
      detail: expect.stringMatching(/No Twitch channel named "streamer"/),
    });
    expect((await checkTwitch({ clientId: 'cid' }, noChannel.deps)).ok).toBe(false);
  });
});

describe('discord check', () => {
  const cfg = { botToken: 't', channelId: '1' };
  const api = (flags: number, channel = () => json({ name: 'nominations' })) =>
    fakeDeps((url) => (url.endsWith('/applications/@me') ? json({ flags }) : channel())).deps;

  it('passes when the bot sees the channel and has Message Content Intent', async () => {
    expect(await checkDiscord(cfg, api(1 << 19))).toEqual({
      ok: true,
      detail: 'The bot can read #nominations.',
    });
  });

  it('catches a missing intent, a bad token and a hidden channel', async () => {
    expect(await checkDiscord(cfg, api(0))).toEqual({
      ok: false,
      detail: expect.stringMatching(/Message Content Intent/),
    });
    expect(
      await checkDiscord(
        cfg,
        api(0, () => json({}, 401)),
      ),
    ).toEqual({ ok: false, detail: expect.stringMatching(/rejected the bot token/) });
    expect(
      await checkDiscord(
        cfg,
        api(0, () => json({}, 403)),
      ),
    ).toEqual({ ok: false, detail: expect.stringMatching(/cannot see that channel/) });
  });
});

describe('restream check', () => {
  it('never spends the refresh token', async () => {
    const { deps, calls } = fakeDeps(() => json({}));
    const r = await checkRestream({ refreshToken: 'r', clientId: 'c', clientSecret: 's' }, deps);
    expect(r.ok).toBeNull();
    expect(calls).toHaveLength(0);
  });

  it('reads the profile with the access token', async () => {
    expect(
      await checkRestream({ accessToken: 'a' }, fakeDeps(() => json({ username: 'kai' })).deps),
    ).toEqual({ ok: true, detail: 'The access token works for kai.' });
    expect((await checkRestream({ accessToken: 'a' }, fakeDeps(() => json({}, 403)).deps)).ok).toBe(
      true,
    );
    expect((await checkRestream({ accessToken: 'a' }, fakeDeps(() => json({}, 401)).deps)).ok).toBe(
      false,
    );
    expect(
      (
        await checkRestream(
          { accessToken: 'a', refreshToken: 'r', clientId: 'c', clientSecret: 's' },
          fakeDeps(() => json({}, 401)).deps,
        )
      ).ok,
    ).toBeNull();
  });
});
