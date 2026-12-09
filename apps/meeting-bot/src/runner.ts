import type { BotState, MeetingPlatform, NormalizedChatMessage } from '@meetdo/shared';
import type { Browser, BrowserContext } from 'playwright';
import { Forwarder } from './forwarder.ts';
import type { Job } from './job.ts';
import { BotRefused } from './platforms/steps.ts';
import type { Platform } from './platforms/types.ts';
import type { StatusReporter } from './status.ts';

export interface RunDeps {
  launch(): Promise<Browser>;
  newContext(browser: Browser): Promise<BrowserContext>;
  platforms: Record<MeetingPlatform, Platform>;
  reporter(job: Job): StatusReporter;
  forwarder(job: Job, onFatal: (err: Error) => void): Pick<Forwarder, 'push' | 'flush'>;
  log(line: string): void;
  admitTimeoutMs: number;
  /** The bot leaves after this long whatever happens, so a forgotten bot never runs for days. */
  maxRunMs: number;
}

const message = (err: unknown) => (err instanceof Error ? err.message : String(err));

/**
 * Runs one bot from start to finish: open a browser, join, read chat until the meeting ends or
 * `signal` aborts, then leave. Every step is reported to meetdo. Never throws.
 */
export async function runJob(job: Job, signal: AbortSignal, deps: RunDeps): Promise<BotState> {
  const log = (line: string) => deps.log(`[${job.id}] ${line}`);
  const reporter = deps.reporter(job);
  const stop = new AbortController();
  const onAbort = () => stop.abort(new Error('Removed from meetdo.'));
  signal.addEventListener('abort', onAbort, { once: true });
  if (signal.aborted) onAbort();
  const cap = setTimeout(
    () => stop.abort(new Error(`Left after ${Math.round(deps.maxRunMs / 3_600_000)} hours.`)),
    deps.maxRunMs,
  );
  let fatal: Error | null = null;
  const forwarder = deps.forwarder(job, (err) => {
    fatal = err;
    stop.abort(err);
  });
  let browser: Browser | undefined;
  let final: { state: BotState; detail?: string };
  try {
    await reporter.report('starting', 'Opening a browser for the bot');
    browser = await deps.launch();
    const context = await deps.newContext(browser);
    const page = await context.newPage();
    const ctx = {
      page,
      job,
      signal: stop.signal,
      report: (s: BotState, d?: string) => reporter.report(s, d),
      chat: (messages: NormalizedChatMessage[]) => {
        for (const m of messages) forwarder.push(m);
      },
      log,
      admitTimeoutMs: deps.admitTimeoutMs,
    };
    const platform = deps.platforms[job.platform];
    await reporter.report('joining', `Joining as “${job.botName}”`);
    await platform.join(ctx);
    if (stop.signal.aborted) throw stop.signal.reason;
    await reporter.report('reading', 'In the meeting and reading chat');
    final = { state: 'left', detail: await platform.stay(ctx) };
  } catch (err) {
    if (fatal) final = { state: 'failed', detail: message(fatal) };
    else if (stop.signal.aborted) final = { state: 'left', detail: message(stop.signal.reason) };
    else if (err instanceof BotRefused) final = { state: 'refused', detail: err.message };
    else final = { state: 'failed', detail: `Something went wrong: ${message(err)}` };
  } finally {
    clearTimeout(cap);
    signal.removeEventListener('abort', onAbort);
  }
  await Promise.race([forwarder.flush(), new Promise((r) => setTimeout(r, 10_000))]);
  // Closing the browser leaves the call.
  await Promise.race([browser?.close().catch(() => {}), new Promise((r) => setTimeout(r, 5_000))]);
  log(`${final.state}: ${final.detail ?? ''}`);
  await reporter.report(final.state, final.detail);
  return final.state;
}

/** The real dependencies, from the worker's config. */
export function forwarderFor(job: Job, onFatal: (err: Error) => void, log: (l: string) => void) {
  return new Forwarder({ url: job.ingestUrl, token: job.token, onFatal, log });
}
