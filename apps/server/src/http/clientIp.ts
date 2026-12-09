import type { IncomingMessage } from 'node:http';
import proxyaddr from 'proxy-addr';
import type { Config } from '../config';

const compiled = new WeakMap<string[], (addr: string, i: number) => boolean>();

/** The caller's address for a raw request (e.g. a socket handshake), trusting proxies exactly as TRUST_PROXY says. */
export function clientIp(req: IncomingMessage, trust: Config['trustProxy']): string {
  if (trust === false) return req.socket.remoteAddress ?? '';
  if (trust === true) return proxyaddr(req, () => true);
  if (Array.isArray(trust)) {
    let fn = compiled.get(trust);
    if (!fn) compiled.set(trust, (fn = proxyaddr.compile(trust)));
    return proxyaddr(req, fn);
  }
  return proxyaddr(req, trust);
}
