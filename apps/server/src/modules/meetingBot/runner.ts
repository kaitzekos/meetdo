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
