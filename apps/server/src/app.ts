import fastifyRateLimit from '@fastify/rate-limit';
import fastifyStatic from '@fastify/static';
import Fastify from 'fastify';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { ZodError } from 'zod';
import { config as defaultConfig, type Config } from './config';
import type { AppContext } from './context';
import { openDb, type Db } from './db';
import { createHub } from './realtime/hub';
import { modules } from './modules';
import { cleanupIdleEvents } from './events/service';

export async function buildApp(opts: { config?: Config; db?: Db; logger?: boolean } = {}) {
  const config = opts.config ?? defaultConfig;
  const app = Fastify({
    logger: opts.logger ?? { level: config.isProduction ? 'info' : 'warn' },
    trustProxy: config.trustProxy,
    bodyLimit: 1024 * 1024,
  });

  // Context is filled in once the hub exists (the bus needs the HTTP server).
  const ctx = { config, db: opts.db ?? openDb(config.dbFile), now: () => Date.now() } as AppContext;
  const { io, bus } = createHub(app.server, () => ctx, modules, config.isProduction ? false : true);
  ctx.bus = bus;

  await app.register(fastifyRateLimit, { global: false });

  app.setErrorHandler((err, _req, reply) => {
    if (err instanceof ZodError) {
      return reply.code(400).send({ error: err.issues.map((i) => `${i.path.join('.') || 'body'}: ${i.message}`).join('; ') });
    }
    const status = (err as { status?: number; statusCode?: number }).status ?? (err as { statusCode?: number }).statusCode ?? 500;
    if (status >= 500) app.log.error(err);
    return reply.code(status).send({ error: status >= 500 ? 'Something went wrong' : (err as Error).message });
  });

  app.get('/api/health', async () => ({ ok: true, version: '0.1.0' }));

  for (const m of modules) await m.routes?.(app, ctx);
  for (const m of modules) await m.start?.(ctx);

  if (existsSync(path.join(config.webDist, 'index.html'))) {
    await app.register(fastifyStatic, { root: config.webDist, wildcard: false, maxAge: '1h' });
    app.setNotFoundHandler((req, reply) => {
      if (req.method !== 'GET' || req.url.startsWith('/api/') || req.url.startsWith('/hooks/') || req.url.startsWith('/socket.io'))
        return reply.code(404).send({ error: 'Not found' });
      return reply.header('cache-control', 'no-cache').sendFile('index.html');
    });
  }

  const cleanup = setInterval(() => {
    const removed = cleanupIdleEvents(ctx);
    if (removed) app.log.info(`Removed ${removed} idle event(s)`);
  }, 60 * 60_000);
  cleanup.unref();
  app.addHook('onClose', async () => {
    clearInterval(cleanup);
    io.close();
  });

  return { app, ctx, io };
}
