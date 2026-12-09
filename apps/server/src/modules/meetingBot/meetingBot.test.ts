import { describe, expect, it, vi } from 'vitest';
import { buildApp } from '../../app';
import { config } from '../../config';
import { createConnector, getConnector, tokenMatches } from '../../connectors/service';
import { openDb } from '../../db';
import { createEvent } from '../../events/service';
import { testContext } from '../../test/helpers';
import { createMeetingBot } from '.';
import { workerRunner, type BotJob, type BotRunner } from './runner';

function fakeRunner(over: Partial<BotRunner> = {}) {
  const launched: BotJob[] = [];
  const stopped: string[] = [];
  const runner: BotRunner = {
    launch: async (job) => void launched.push(job),
    stop: async (id) => void stopped.push(id),
    check: async () => ({ ok: true, detail: 'The bot worker is up.' }),
    ...over,
  };
  return { runner, launched, stopped };
}

function setup(maxBots = 2) {
  const t = testContext();
  t.ctx.config = { ...config, maxBots, botCallbackUrl: 'http://meetdo:3000' };
  const event = createEvent(t.ctx, 'Town hall');
  const add = (url = 'https://meet.google.com/abc-defg-hij', botName = '') =>
    createConnector(t.ctx, event.id, 'meeting-bot', '', { url, botName }).connector.id;
  return { ...t, event, add };
}

const status = (ctx: ReturnType<typeof setup>['ctx'], id: string) => {
  const r = getConnector(ctx, id)!;
  return [r.status, r.statusDetail, r.enabled];
};

describe('meeting bot driver', () => {
  it('sends a bot with a fresh token and callback URLs', async () => {
    const { ctx, event, add } = setup();
    const f = fakeRunner();
    const bot = createMeetingBot(f.runner);
    const id = add('meet.google.com/abc-defg-hij?pli=1', ' Awards bot ');
    bot.driver.start(ctx, id, event.id, {
      url: 'meet.google.com/abc-defg-hij?pli=1',
      botName: ' Awards bot ',
    });
    await Promise.resolve();
    const job = f.launched[0]!;
    expect(job).toMatchObject({
      id,
      platform: 'meet',
      url: 'https://meet.google.com/abc-defg-hij',
      botName: 'Awards bot',
      ingestUrl: `http://meetdo:3000/api/events/${event.id}/ingest`,
      statusUrl: `http://meetdo:3000/api/connectors/${id}/bot-status`,
    });
    expect(tokenMatches(getConnector(ctx, id)!, job.token)).toBe(true);
    expect(status(ctx, id).slice(0, 2)).toEqual(['starting', 'Sending the bot…']);
  });

  it('calls back on the port meetdo really uses when no address is set', () => {
    const { ctx, event, add } = setup();
    ctx.config = { ...ctx.config, botCallbackUrl: null, port: 3001 };
    const f = fakeRunner();
    createMeetingBot(f.runner).driver.start(ctx, add(), event.id, {
      url: 'https://meet.google.com/abc-defg-hij',
    });
    expect(f.launched[0]!.statusUrl).toMatch(/^http:\/\/127\.0\.0\.1:3001\/api\/connectors\//);
  });

  it('passes the Zoom meeting number and passcode', async () => {
    const { ctx, event, add } = setup();
    const f = fakeRunner();
    const url = 'https://us02web.zoom.us/j/85012345678?pwd=abc';
    createMeetingBot(f.runner).driver.start(ctx, add(url), event.id, { url });
    expect(f.launched[0]).toMatchObject({
      platform: 'zoom',
      meetingNumber: '85012345678',
      passcode: 'abc',
    });
  });

  it('refuses bad links and more bots than MAX_BOTS', () => {
    const { ctx, event, add } = setup(1);
    const f = fakeRunner();
    const bot = createMeetingBot(f.runner);
    const bad = add('https://example.com/x');
    bot.driver.start(ctx, bad, event.id, { url: 'https://example.com/x' });
    expect(status(ctx, bad)[0]).toBe('error');

    const one = add();
    const two = add();
    bot.driver.start(ctx, one, event.id, { url: 'https://meet.google.com/abc-defg-hij' });
    bot.driver.start(ctx, two, event.id, { url: 'https://meet.google.com/abc-defg-hij' });
    expect(f.launched).toHaveLength(1);
    expect(status(ctx, two).slice(0, 2)).toEqual([
      'error',
      'All 1 bots are in meetings. Remove one, then send this one again.',
    ]);
  });

  it('makes the bot leave when the source stops, and frees its place', () => {
    const { ctx, event, add } = setup(1);
    const f = fakeRunner();
    const bot = createMeetingBot(f.runner);
    const id = add();
    const handle = bot.driver.start(ctx, id, event.id, {
      url: 'https://meet.google.com/abc-defg-hij',
    });
    handle.stop();
    handle.stop();
    expect(f.stopped).toEqual([id]);
    expect(bot.active.size).toBe(0);
  });

  it('shows why the runner could not send the bot', async () => {
    const { ctx, event, add } = setup();
    const f = fakeRunner({
      launch: () => Promise.reject(new Error('The bot worker said no: busy')),
    });
    const bot = createMeetingBot(f.runner);
    const id = add();
    bot.driver.start(ctx, id, event.id, { url: 'https://meet.google.com/abc-defg-hij' });
    await new Promise((r) => setTimeout(r, 0));
    expect(status(ctx, id).slice(0, 2)).toEqual(['error', 'The bot worker said no: busy']);
    expect(bot.active.size).toBe(0);
  });

  it('turns the source off when the bot is done', () => {
    const { ctx, event, add } = setup();
    const bot = createMeetingBot(fakeRunner().runner);
    const id = add();
    bot.driver.start(ctx, id, event.id, { url: 'https://meet.google.com/abc-defg-hij' });
    bot.report(ctx, id, { state: 'waiting', detail: 'Waiting for the host to let the bot in' });
    expect(status(ctx, id)).toEqual(['waiting', 'Waiting for the host to let the bot in', true]);
    bot.report(ctx, id, { state: 'refused', detail: 'The host did not let the bot in.' });
    expect(status(ctx, id)).toEqual(['error', 'The host did not let the bot in.', false]);
    expect(bot.active.size).toBe(0);
  });

  it('tests the link and the runner', async () => {
    const { ctx } = setup();
    const bot = createMeetingBot(fakeRunner().runner);
    expect((await bot.driver.check!(ctx, { url: 'nope' })).ok).toBe(false);
    const zoom = await bot.driver.check!(ctx, { url: 'https://zoom.us/j/85012345678' });
    expect(zoom).toEqual({
      ok: true,
      detail:
        'The bot worker is up. The bot will join Zoom as “meetdo chat reader”. Zoom only lets the bot into meetings on the bot app’s own account.',
    });
  });
});

describe('worker runner', () => {
  it('talks to the worker API with the secret', async () => {
    const fetch = vi.fn(async (url: string) =>
      url.endsWith('/health')
        ? Response.json({ ok: true, jobs: 2, maxJobs: 2 })
        : url.endsWith('/jobs')
          ? Response.json({ error: 'This worker is already running 2 bots.' }, { status: 429 })
          : new Response(null, { status: 404 }),
    );
    const r = workerRunner({
      url: 'http://bot:3100',
      secret: 's',
      fetch: fetch as unknown as typeof globalThis.fetch,
    });
    await expect(r.launch({ id: 'c1' } as BotJob)).rejects.toThrow(
      'This worker is already running 2 bots.',
    );
    await expect(r.stop('c1')).resolves.toBeUndefined();
    expect(await r.check()).toEqual({
      ok: false,
      detail: 'The bot worker is busy: 2 of 2 bots are in meetings.',
    });
    const [, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(init.headers).toMatchObject({ authorization: 'Bearer s' });
  });
});

describe('POST /api/connectors/:cid/bot-status', () => {
  it('takes steps from the bot with its token only', async () => {
    const { app, ctx } = await buildApp({ db: openDb(':memory:'), logger: false });
    const event = createEvent(ctx, 'Town hall');
    const { connector, ingestToken } = createConnector(ctx, event.id, 'meeting-bot', '', {
      url: 'https://meet.google.com/abc-defg-hij',
    });
    const post = (token: string, body: unknown) =>
      app.inject({
        method: 'POST',
        url: `/api/connectors/${connector.id}/bot-status`,
        headers: { authorization: `Bearer ${token}` },
        payload: body as object,
      });
    expect((await post('wrong', { state: 'reading' })).statusCode).toBe(401);
    expect((await post(ingestToken, { state: 'dancing' })).statusCode).toBe(400);
    expect((await post(ingestToken, { state: 'reading' })).statusCode).toBe(200);
    expect(getConnector(ctx, connector.id)!.status).toBe('connected');
    expect(
      (await post(ingestToken, { state: 'left', detail: 'The call has ended' })).statusCode,
    ).toBe(200);
    expect(getConnector(ctx, connector.id)).toMatchObject({ status: 'left', enabled: false });
    await app.close();
  });
});
