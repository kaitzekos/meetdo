import type { AddressInfo } from 'node:net';
import type { BotState } from '@meetdo/shared';
import type { Browser, BrowserContext } from 'playwright';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ConfigError, loadConfig } from './config.ts';
import { JobError, parseJob, type Job } from './job.ts';
import { BotRefused } from './platforms/steps.ts';
import type { BotContext, Platform } from './platforms/types.ts';
import { runJob, type RunDeps } from './runner.ts';
import { createWorker } from './server.ts';
import { createStatusReporter } from './status.ts';

const goodJob = {
  id: 'c1',
  platform: 'meet',
  url: 'https://meet.google.com/abc-defg-hij',
  botName: 'Chat reader',
  ingestUrl: 'http://meetdo:3000/api/events/e1/ingest',
  statusUrl: 'http://meetdo:3000/api/connectors/c1/bot-status',
  token: 'tok',
};

describe('parseJob', () => {
  it('accepts a job and fills in the bot name', () => {
    expect(parseJob(goodJob)).toEqual(goodJob);
    expect(parseJob({ ...goodJob, botName: undefined }).botName).toBe('meetdo chat reader');
  });

  it('only opens links on the platform’s own site', () => {
    for (const url of [
      'https://evil.example/abc',
      'http://meet.google.com/abc-defg-hij',
      'https://teams.microsoft.com/l/meetup-join/x',
      'file:///etc/passwd',
    ])
      expect(() => parseJob({ ...goodJob, url }), url).toThrow(JobError);
    expect(
      parseJob({ ...goodJob, platform: 'teams', url: 'https://teams.live.com/meet/1' }).platform,
    ).toBe('teams');
  });

  it('needs a meeting number for Zoom and names every problem', () => {
    const zoom = { ...goodJob, platform: 'zoom', url: 'https://us02web.zoom.us/j/85012345678' };
    expect(parseJob({ ...zoom, meetingNumber: '85012345678' })).toMatchObject({
      meetingNumber: '85012345678',
      passcode: '',
    });
    expect(() => parseJob(zoom)).toThrow(/meetingNumber/);
    expect(() => parseJob({})).toThrow(/platform.*url.*id.*ingestUrl.*statusUrl.*token/);
  });
});

describe('loadConfig', () => {
  it('needs a worker secret unless it runs one job', () => {
    expect(() => loadConfig({})).toThrow(ConfigError);
    expect(() => loadConfig({ BOT_WORKER_SECRET: 'short' })).toThrow(/16 characters/);
    expect(loadConfig({ BOT_JOB: JSON.stringify(goodJob) }).job).toEqual(goodJob);
    expect(loadConfig({ BOT_WORKER_SECRET: 'x'.repeat(16) })).toMatchObject({
      port: 3100,
      maxJobs: 2,
      headless: true,
      admitTimeoutMs: 600_000,
    });
  });
});

describe('status reporter', () => {
  it('posts the state with the token and stops retrying on a 4xx', async () => {
    const fetch = vi.fn(async () => new Response(null, { status: 404 }));
    const r = createStatusReporter({ url: 'http://x/s', token: 't', fetch, retryMs: 1 });
    await r.report('waiting', 'Waiting for the host');
    expect(fetch).toHaveBeenCalledOnce();
    const [, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(init.headers).toMatchObject({ authorization: 'Bearer t' });
    expect(JSON.parse(init.body as string)).toEqual({
      state: 'waiting',
      detail: 'Waiting for the host',
    });
  });

  it('retries network failures', async () => {
    const fetch = vi
      .fn()
      .mockRejectedValueOnce(new Error('down'))
      .mockResolvedValueOnce(new Response('{}', { status: 200 }));
    await createStatusReporter({ url: 'http://x/s', token: 't', fetch, retryMs: 1 }).report(
      'reading',
    );
    expect(fetch).toHaveBeenCalledTimes(2);
  });
});

describe('worker API', () => {
  const secret = 's'.repeat(20);
  let close: () => void = () => {};
  afterEach(() => close());

  async function start(
    run = vi.fn(
      (_job: Job, signal: AbortSignal) =>
        new Promise<void>((r) => signal.addEventListener('abort', () => r())),
    ),
  ) {
    const w = createWorker({ secret, maxJobs: 1, run, log: () => {} });
    await new Promise<void>((r) => w.server.listen(0, '127.0.0.1', r));
    close = () => w.server.close();
    const base = `http://127.0.0.1:${(w.server.address() as AddressInfo).port}`;
    const call = (method: string, path: string, body?: unknown, auth = secret) =>
      fetch(base + path, {
        method,
        headers: { authorization: `Bearer ${auth}`, 'content-type': 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
    return { w, run, call };
  }

  it('starts, replaces and stops a bot', async () => {
    const { w, run, call } = await start();
    expect((await call('POST', '/jobs', goodJob)).status).toBe(202);
    expect(w.jobs.size).toBe(1);
    // Same id again: the old bot leaves and a new one starts.
    expect((await call('POST', '/jobs', goodJob)).status).toBe(202);
    expect(run).toHaveBeenCalledTimes(2);
    expect((run.mock.calls[0]![1] as AbortSignal).aborted).toBe(true);
    expect((await call('DELETE', '/jobs/c1')).status).toBe(200);
    expect(w.jobs.size).toBe(0);
    expect((await call('DELETE', '/jobs/c1')).status).toBe(404);
  });

  it('refuses wrong secrets, bad jobs and more bots than allowed', async () => {
    const { call } = await start();
    expect((await call('POST', '/jobs', goodJob, 'nope')).status).toBe(401);
    expect((await call('POST', '/jobs', { ...goodJob, url: 'https://evil.example' })).status).toBe(
      400,
    );
    expect((await call('POST', '/jobs', goodJob)).status).toBe(202);
    const busy = await call('POST', '/jobs', { ...goodJob, id: 'c2' });
    expect(busy.status).toBe(429);
    const health = await (await call('GET', '/health', undefined, '')).json();
    expect(health).toEqual({ ok: true, jobs: 1, maxJobs: 1 });
  });
});

describe('runJob', () => {
  const job = parseJob(goodJob);

  function deps(platform: Platform) {
    const states: [BotState, string | undefined][] = [];
    const pushed: unknown[] = [];
    const close = vi.fn(async () => {});
    const page = {} as never;
    const d: RunDeps = {
      launch: async () => ({ close }) as unknown as Browser,
      newContext: async () => ({ newPage: async () => page }) as unknown as BrowserContext,
      platforms: { meet: platform, teams: platform, zoom: platform },
      reporter: () => ({
        report: async (s, detail) => {
          states.push([s, detail]);
        },
      }),
      forwarder: () => ({ push: (m) => (pushed.push(m), true), flush: async () => {} }),
      log: () => {},
      admitTimeoutMs: 1000,
      maxRunMs: 60_000,
    };
    return { d, states, pushed, close };
  }

  it('walks through every step, forwards chat and closes the browser', async () => {
    const t = deps({
      async join(ctx: BotContext) {
        await ctx.report('waiting', 'Waiting for the host');
        ctx.chat([{ connector: 'meeting-bot', senderName: 'A', text: 'hi', sentAt: 1 }]);
      },
      stay: async () => 'The call has ended',
    });
    expect(await runJob(job, new AbortController().signal, t.d)).toBe('left');
    expect(t.states.map(([s]) => s)).toEqual(['starting', 'joining', 'waiting', 'reading', 'left']);
    expect(t.states.at(-1)![1]).toBe('The call has ended');
    expect(t.pushed).toHaveLength(1);
    expect(t.close).toHaveBeenCalled();
  });

  it('reports a refusal and a crash in plain words', async () => {
    const refused = deps({
      join: async () => {
        throw new BotRefused('The host did not let the bot in.');
      },
      stay: async () => '',
    });
    expect(await runJob(job, new AbortController().signal, refused.d)).toBe('refused');
    expect(refused.states.at(-1)).toEqual(['refused', 'The host did not let the bot in.']);

    const broken = deps({
      join: async () => {
        throw new Error('selector timeout');
      },
      stay: async () => '',
    });
    expect(await runJob(job, new AbortController().signal, broken.d)).toBe('failed');
    expect(broken.states.at(-1)![1]).toContain('selector timeout');
    expect(broken.close).toHaveBeenCalled();
  });

  it('leaves when meetdo removes the bot', async () => {
    const abort = new AbortController();
    const t = deps({
      join: async () => {},
      stay: (ctx) =>
        new Promise((r) => {
          ctx.signal.addEventListener('abort', () => r('Removed from meetdo.'));
          abort.abort();
        }),
    });
    expect(await runJob(job, abort.signal, t.d)).toBe('left');
    expect(t.states.at(-1)).toEqual(['left', 'Removed from meetdo.']);
  });
});
