import { createHash, timingSafeEqual } from 'node:crypto';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { JobError, parseJob, type Job } from './job.ts';

export interface WorkerOptions {
  secret: string;
  maxJobs: number;
  run(job: Job, signal: AbortSignal): Promise<unknown>;
  log(line: string): void;
}

const digest = (s: string) => createHash('sha256').update(s).digest();

/**
 * The worker's API, for meetdo servers that send bots to it (BOT_RUNNER=worker):
 *   POST   /jobs      start a bot (replaces a running bot with the same id)
 *   DELETE /jobs/:id  make that bot leave
 *   GET    /health    how many bots are running
 * Everything but /health needs `Authorization: Bearer <BOT_WORKER_SECRET>`.
 */
export function createWorker(o: WorkerOptions) {
  const jobs = new Map<string, { abort: AbortController; done: Promise<unknown> }>();
  const secret = digest(o.secret);

  const authorized = (req: IncomingMessage) => {
    const m = /^Bearer (.+)$/.exec(req.headers.authorization ?? '');
    return Boolean(m) && timingSafeEqual(digest(m![1]!), secret);
  };

  async function body(req: IncomingMessage): Promise<unknown> {
    let size = 0;
    const chunks: Buffer[] = [];
    for await (const chunk of req) {
      size += (chunk as Buffer).length;
      if (size > 64 * 1024) throw new JobError('body too large');
      chunks.push(chunk as Buffer);
    }
    try {
      return JSON.parse(Buffer.concat(chunks).toString('utf8'));
    } catch {
      throw new JobError('body must be JSON');
    }
  }

  async function stop(id: string) {
    const j = jobs.get(id);
    if (!j) return false;
    j.abort.abort();
    await j.done;
    return true;
  }

  function start(job: Job) {
    const abort = new AbortController();
    const done = o
      .run(job, abort.signal)
      .catch((err) => o.log(`[${job.id}] crashed: ${err instanceof Error ? err.stack : err}`))
      .finally(() => {
        if (jobs.get(job.id)?.abort === abort) jobs.delete(job.id);
      });
    jobs.set(job.id, { abort, done });
  }

  async function handle(req: IncomingMessage, res: ServerResponse) {
    const send = (status: number, data: unknown) => {
      res.writeHead(status, { 'content-type': 'application/json' });
      res.end(JSON.stringify(data));
    };
    const url = new URL(req.url ?? '/', 'http://worker');
    if (req.method === 'GET' && url.pathname === '/health')
      return send(200, { ok: true, jobs: jobs.size, maxJobs: o.maxJobs });
    if (!authorized(req)) return send(401, { error: 'Missing or wrong worker secret' });

    if (req.method === 'POST' && url.pathname === '/jobs') {
      let job: Job;
      try {
        job = parseJob(await body(req));
      } catch (err) {
        if (err instanceof JobError) return send(400, { error: err.message });
        throw err;
      }
      await stop(job.id);
      if (jobs.size >= o.maxJobs)
        return send(429, { error: `This worker is already running ${o.maxJobs} bots.` });
      start(job);
      o.log(`[${job.id}] started for ${job.platform}`);
      return send(202, { id: job.id });
    }
    const m = /^\/jobs\/([\w-]+)$/.exec(url.pathname);
    if (req.method === 'DELETE' && m) {
      const found = await stop(m[1]!);
      return send(found ? 200 : 404, { ok: found });
    }
    send(404, { error: 'Not found' });
  }

  const server = createServer((req, res) => {
    handle(req, res).catch((err) => {
      o.log(`request failed: ${err instanceof Error ? err.message : err}`);
      if (!res.headersSent) res.writeHead(500).end();
    });
  });

  return {
    server,
    jobs,
    /** Makes every bot leave (on shutdown). */
    async stopAll() {
      await Promise.all([...jobs.keys()].map(stop));
    },
  };
}
