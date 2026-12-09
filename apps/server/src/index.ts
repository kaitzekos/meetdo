import { buildApp } from './app';
import { config } from './config';

const { app, ctx } = await buildApp();
// cloudflared is a separate program; make sure it never outlives meetdo.
process.once('exit', () => ctx.share?.stop());
await app.listen({ port: config.port, host: config.host });
console.log(`meetdo listening on http://localhost:${config.port}`);

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    void app.close().then(() => process.exit(0));
  });
}
