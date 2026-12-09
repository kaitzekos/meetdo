import { describe, expect, it } from 'vitest';
import { checkFacebook } from './facebookLive';
import { checkTeams } from './teamsGraph';

const json = (body: unknown, status = 200) => Response.json(body, { status });
const answer = (route: (url: string) => Response) =>
  (async (input: string | URL | Request) => route(String(input))) as typeof fetch;

describe('teams check', () => {
  const cfg = {
    tenantId: 't',
    clientId: 'c',
    clientSecret: 's',
    chatId: '19:meeting_abc@thread.v2',
  };
  const signIn = (url: string, chat: () => Response) =>
    url.includes('login.microsoftonline.com')
      ? json({ access_token: 'at', expires_in: 3600 })
      : chat();

  it('needs a public https address before anything else', async () => {
    expect(
      await checkTeams(
        cfg,
        null,
        answer(() => json({})),
      ),
    ).toEqual({ ok: false, detail: expect.stringMatching(/PUBLIC_URL/) });
  });

  it('signs in and reads one message', async () => {
    expect(
      (
        await checkTeams(
          cfg,
          'https://meetdo.example.com',
          answer((u) => signIn(u, () => json({ value: [] }))),
        )
      ).ok,
    ).toBe(true);
  });

  it('points at consent and protected API approval when Graph refuses', async () => {
    const r = await checkTeams(
      cfg,
      'https://meetdo.example.com',
      answer((u) => signIn(u, () => json({ error: { message: 'Forbidden' } }, 403))),
    );
    expect(r).toEqual({ ok: false, detail: expect.stringMatching(/protected API approval/) });
    const bad = await checkTeams(
      cfg,
      'https://meetdo.example.com',
      answer(() => json({ error_description: 'AADSTS7000215: Invalid client secret' }, 401)),
    );
    expect(bad).toEqual({
      ok: false,
      detail: expect.stringMatching(/Microsoft sign-in failed \(AADSTS7000215/),
    });
  });
});

describe('facebook check', () => {
  const cfg = { pageAccessToken: 'p', liveVideoId: '123' };

  it('reports live, scheduled and ended videos', async () => {
    expect(
      await checkFacebook(
        cfg,
        answer(() => json({ status: 'LIVE' })),
      ),
    ).toEqual({ ok: true, detail: 'The token works and the video is live.' });
    expect(
      await checkFacebook(
        cfg,
        answer(() => json({ status: 'SCHEDULED_UNPUBLISHED' })),
      ),
    ).toEqual({
      ok: true,
      detail: expect.stringMatching(/not live yet \(scheduled unpublished\)/),
    });
    expect(
      (
        await checkFacebook(
          cfg,
          answer(() => json({ status: 'VOD' })),
        )
      ).ok,
    ).toBe(false);
  });

  it('explains a rejected token and missing details', async () => {
    expect(
      await checkFacebook(
        cfg,
        answer(() => json({ error: { code: 190 } }, 400)),
      ),
    ).toEqual({ ok: false, detail: expect.stringMatching(/rejected the Page access token/) });
    expect(
      (
        await checkFacebook(
          { liveVideoId: '1' },
          answer(() => json({})),
        )
      ).ok,
    ).toBe(false);
  });
});
