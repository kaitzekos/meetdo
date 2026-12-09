import net from 'node:net';
import { buildApp } from './app';
import { config } from './config';

/** True when something already answers on the port. Windows lets two apps listen on one port, so binding alone can't tell. */
function answers(port: number, host: string): Promise<boolean> {
  return new Promise((resolve) => {
    const s = net.connect({ port, host });
    s.setTimeout(300);
    s.once('connect', () => {
      s.destroy();
      resolve(true);
    });
    s.once('timeout', () => {
      s.destroy();
      resolve(false);
    });
    s.once('error', () => resolve(false));
  });
}

const busy = async (port: number) =>
  (await answers(port, '127.0.0.1')) || (await answers(port, '::1'));

// Another app on the same port would get every visit to localhost instead of meetdo, with no error anywhere.
// Without an explicit PORT, move to the next free one; with one, stop and say why.
if (await busy(config.port)) {
  if (process.env.PORT) {
    console.error(
      `Port ${config.port} is already used by another app. Stop that app or set a different PORT.`,
    );
    process.exit(1);
  }
  const wanted = config.port;
  while (await busy(config.port)) config.port += 1;
  console.log(`Port ${wanted} is used by another app, so meetdo uses port ${config.port}.`);
}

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
