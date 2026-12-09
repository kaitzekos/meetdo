import { buildApp } from './app';
import { config } from './config';

const { app } = await buildApp();
await app.listen({ port: config.port, host: config.host });
console.log(`meetdo listening on http://localhost:${config.port}`);

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    void app.close().then(() => process.exit(0));
  });
}
