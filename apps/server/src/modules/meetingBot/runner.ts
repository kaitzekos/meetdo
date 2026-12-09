import type { CheckResult } from '../../connectors/pull/common';

/** What the server sends to wherever bots run. Mirrors the worker's Job (apps/meeting-bot/src/job.ts). */
export interface BotJob {
  id: string;
  platform: 'meet' | 'teams' | 'zoom';
  url: string;
  botName: string;
  ingestUrl: string;
  statusUrl: string;
  token: string;
  meetingNumber?: string;
  passcode?: string;
}

/** Starts and stops bots. One implementation per BOT_RUNNER value. */
export interface BotRunner {
  launch(job: BotJob): Promise<void>;
  stop(id: string): Promise<void>;
  /** Whether bots can be sent right now, in a sentence for the operator. */
  check(): Promise<CheckResult>;
}

export class RunnerError extends Error {}

const errorText = async (res: Response) => {
  const body = (await res.json().catch(() => null)) as { error?: string } | null;
  return body?.error ?? `HTTP ${res.status}`;
};

/** BOT_RUNNER=worker: a meetdo bot worker (apps/meeting-bot in server mode) at BOT_WORKER_URL. */
export function workerRunner(o: { url: string; secret: string; fetch?: typeof fetch }): BotRunner {
  const doFetch = o.fetch ?? ((input, init) => fetch(input, init));
  const call = (method: string, path: string, body?: unknown) =>
    doFetch(`${o.url}${path}`, {
      method,
      headers: { authorization: `Bearer ${o.secret}`, 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(10_000),
    });
  return {
    async launch(job) {
      const res = await call('POST', '/jobs', job);
      if (!res.ok) throw new RunnerError(`The bot worker said no: ${await errorText(res)}`);
    },
    async stop(id) {
      const res = await call('DELETE', `/jobs/${encodeURIComponent(id)}`);
      if (!res.ok && res.status !== 404) throw new RunnerError(await errorText(res));
    },
    async check() {
      try {
        const res = await doFetch(`${o.url}/health`, { signal: AbortSignal.timeout(5_000) });
        if (!res.ok) return { ok: false, detail: `The bot worker answered HTTP ${res.status}.` };
        const h = (await res.json()) as { jobs: number; maxJobs: number };
        return h.jobs >= h.maxJobs
          ? {
              ok: false,
              detail: `The bot worker is busy: ${h.jobs} of ${h.maxJobs} bots are in meetings.`,
            }
          : {
              ok: true,
              detail: `The bot worker is up (${h.jobs} of ${h.maxJobs} bots in meetings).`,
            };
      } catch {
        return { ok: false, detail: `Can’t reach the bot worker at ${o.url}. Is it running?` };
      }
    },
  };
}

/** BOT_RUNNER=off. */
export const offRunner: BotRunner = {
  launch: async () => {
    throw new RunnerError(OFF);
  },
  stop: async () => {},
  check: async () => ({ ok: false, detail: OFF }),
};
const OFF =
  'The meeting bot is not set up on this server. Its admin sets BOT_RUNNER and runs the bot worker (see docs/connectors/meeting-bot.md).';

export interface FlyOptions {
  apiToken: string;
  app: string;
  image: string;
  region: string | null;
  memoryMb: number;
  /** Extra environment for each bot Machine (Zoom SDK keys). */
  env?: Record<string, string>;
  fetch?: typeof fetch;
  /** The Machines API. */
  api?: string;
}

interface FlyMachine {
  id: string;
  state: string;
}

/**
 * BOT_RUNNER=fly: each bot gets its own Fly Machine running the bot image in one-shot mode (BOT_JOB).
 * The Machine destroys itself when the bot leaves (auto_destroy, never restarted), so nothing keeps
 * running or billing after a meeting. Machines carry the source id in their metadata, which is how stop() finds them.
 */
export function flyRunner(o: FlyOptions): BotRunner {
  const doFetch = o.fetch ?? ((input, init) => fetch(input, init));
  const base = `${o.api ?? 'https://api.machines.dev'}/v1/apps/${encodeURIComponent(o.app)}/machines`;
  // `fly tokens create deploy` prints the token with its scheme ("FlyV1 fm2_..."); older tokens are bare.
  const token = o.apiToken.trim();
  const authorization = /^(FlyV1|Bearer) /.test(token) ? token : `Bearer ${token}`;
  const call = (method: string, path: string, body?: unknown) =>
    doFetch(`${base}${path}`, {
      method,
      headers: { authorization, 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(20_000),
    });
  const flyError = async (res: Response, what: string) =>
    new RunnerError(`Fly.io could not ${what}: ${await errorText(res)}`);

  async function machinesFor(id: string): Promise<FlyMachine[]> {
    const res = await call('GET', `?metadata.meetdo_connector=${encodeURIComponent(id)}`);
    if (!res.ok) throw await flyError(res, 'list the bot Machines');
    return ((await res.json()) as FlyMachine[]).filter((m) => m.state !== 'destroyed');
  }

  async function stop(id: string) {
    for (const m of await machinesFor(id)) {
      // SIGINT lets the bot leave the meeting and send its last messages; the Machine then destroys itself.
      const res = await call('POST', `/${m.id}/stop`, { timeout: '20s' });
      if (!res.ok) await call('DELETE', `/${m.id}?force=true`);
    }
  }

  return {
    async launch(job) {
      await stop(job.id);
      const res = await call('POST', '', {
        name: `bot-${job.id.slice(0, 8)}-${Date.now().toString(36)}`,
        ...(o.region && { region: o.region }),
        config: {
          image: o.image,
          env: { ...o.env, BOT_JOB: JSON.stringify(job) },
          auto_destroy: true,
          restart: { policy: 'no' },
          guest: { cpu_kind: 'shared', cpus: 2, memory_mb: o.memoryMb },
          metadata: { meetdo_connector: job.id },
        },
      });
      if (!res.ok) throw await flyError(res, 'start a bot Machine');
    },
    stop,
    async check() {
      try {
        const res = await call('GET', '?summary=true');
        if (res.status === 401 || res.status === 403)
          return { ok: false, detail: `Fly.io refused FLY_API_TOKEN for the app ${o.app}.` };
        if (res.status === 404)
          return { ok: false, detail: `There is no Fly app called ${o.app}.` };
        if (!res.ok) return { ok: false, detail: `Fly.io answered HTTP ${res.status}.` };
        const running = ((await res.json()) as FlyMachine[]).filter((m) => m.state === 'started');
        return {
          ok: true,
          detail: `Bots run on Fly.io in ${o.app} (${running.length} in meetings now).`,
        };
      } catch {
        return { ok: false, detail: 'Can’t reach the Fly.io Machines API.' };
      }
    },
  };
}
