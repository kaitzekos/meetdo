import { launchBrowser, newBotContext } from './browser.ts';
import { ConfigError, loadConfig } from './config.ts';
import { JobError, parseJob } from './job.ts';
import { meet } from './platforms/meet.ts';
import { teams } from './platforms/teams.ts';
import { zoomPlatform } from './platforms/zoom/index.ts';
import { forwarderFor, runJob, type RunDeps } from './runner.ts';
import { createWorker } from './server.ts';
import { createStatusReporter } from './status.ts';

const log = (line: string) => console.log(`${new Date().toISOString()} [meeting-bot] ${line}`);

function fail(message: string): never {
  console.error(`[meeting-bot] ${message}`);
  process.exit(2);
}

let cfg;
try {
  cfg = loadConfig(process.env);
} catch (err) {
  if (err instanceof ConfigError) fail(`Configuration problem:\n${err.message}`);
  throw err;
}

const deps: RunDeps = {
  launch: () => launchBrowser({ channel: cfg.browser, headless: cfg.headless, log }),
  newContext: newBotContext,
  platforms: { meet, teams, zoom: zoomPlatform(cfg.zoom) },
  reporter: (job) => createStatusReporter({ url: job.statusUrl, token: job.token, log }),
  forwarder: (job, onFatal) => forwarderFor(job, onFatal, (l) => log(`[${job.id}] ${l}`)),
  log,
  admitTimeoutMs: cfg.admitTimeoutMs,
  maxRunMs: cfg.maxRunMs,
};

if (cfg.job) {
  // One-shot: run the job from BOT_JOB and exit when the bot leaves.
  let job;
  try {
    job = parseJob(cfg.job);
  } catch (err) {
    if (err instanceof JobError) fail(`BOT_JOB: ${err.message}`);
    throw err;
  }
  const abort = new AbortController();
  for (const sig of ['SIGINT', 'SIGTERM'] as const) process.on(sig, () => abort.abort());
  await runJob(job, abort.signal, deps);
  process.exit(0);
} else {
  const worker = createWorker({
    secret: cfg.secret!,
    maxJobs: cfg.maxJobs,
    run: (job, signal) => runJob(job, signal, deps),
    log,
  });
  worker.server.listen(cfg.port, cfg.host, () =>
    log(`worker listening on ${cfg.host}:${cfg.port}, up to ${cfg.maxJobs} bots`),
  );
  let exiting = false;
  const shutdown = async (sig: string) => {
    if (exiting) return;
    exiting = true;
    log(`${sig}: making every bot leave`);
    await Promise.race([worker.stopAll(), new Promise((r) => setTimeout(r, 20_000))]);
    worker.server.close();
    process.exit(0);
  };
  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}
