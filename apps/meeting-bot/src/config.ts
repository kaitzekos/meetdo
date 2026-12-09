export interface WorkerConfig {
  /** One-shot mode: run this job, then exit (Fly machines, Vercel Sandbox). */
  job?: unknown;
  secret?: string;
  host: string;
  port: number;
  maxJobs: number;
  browser?: string;
  headless: boolean;
  admitTimeoutMs: number;
  maxRunMs: number;
  zoom: { sdkKey?: string; sdkSecret?: string; sdkVersion: string };
}

export class ConfigError extends Error {}

const num = (v: string | undefined, fallback: number) => {
  const n = Number(v);
  return v && Number.isFinite(n) && n > 0 ? n : fallback;
};

/** Reads the worker's environment. Throws ConfigError with every problem at once. */
export function loadConfig(env: Record<string, string | undefined>): WorkerConfig {
  const get = (k: string) => env[k]?.trim() || undefined;
  const problems: string[] = [];
  let job: unknown;
  if (get('BOT_JOB')) {
    try {
      job = JSON.parse(get('BOT_JOB')!);
    } catch {
      problems.push('BOT_JOB must be JSON');
    }
  }
  const secret = get('BOT_WORKER_SECRET');
  if (!job && !secret)
    problems.push('BOT_WORKER_SECRET is required (meetdo sends it with every request)');
  if (secret && secret.length < 16)
    problems.push('BOT_WORKER_SECRET must be at least 16 characters');
  const browser = get('BOT_BROWSER');
  if (browser && !['chromium', 'chrome', 'msedge'].includes(browser))
    problems.push('BOT_BROWSER must be chromium, chrome or msedge');
  if (problems.length) throw new ConfigError(problems.join('\n'));
  return {
    job,
    secret,
    host: get('HOST') ?? '0.0.0.0',
    port: num(get('PORT'), 3100),
    maxJobs: num(get('MAX_BOTS'), 2),
    browser,
    headless: get('BOT_HEADLESS') !== 'false',
    admitTimeoutMs: num(get('BOT_ADMIT_MINUTES'), 10) * 60_000,
    maxRunMs: num(get('BOT_MAX_HOURS'), 6) * 3_600_000,
    zoom: {
      sdkKey: get('ZOOM_SDK_KEY'),
      sdkSecret: get('ZOOM_SDK_SECRET'),
      sdkVersion: get('ZOOM_SDK_VERSION') ?? '6.10.5',
    },
  };
}
