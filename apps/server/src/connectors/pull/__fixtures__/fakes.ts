import type { NormalizedChatMessage } from '@meetdo/shared';
import type { Deps, Sink, SocketLike } from '../common';

/** A WebSocket stand-in: tests push frames in with emit() and read what the driver sent. */
export class FakeSocket implements SocketLike {
  sent: unknown[] = [];
  closedWith: number | null = null;
  onopen: (() => void) | null = null;
  onmessage: ((ev: { data: unknown }) => void) | null = null;
  onclose: ((ev: { code: number; reason: string }) => void) | null = null;
  onerror: (() => void) | null = null;
  constructor(public url: string) {}
  send(data: string) {
    this.sent.push(JSON.parse(data));
  }
  close(code = 1000) {
    this.closedWith = code;
  }
  emit(frame: unknown) {
    this.onmessage?.({ data: JSON.stringify(frame) });
  }
  serverClose(code: number) {
    this.onclose?.({ code, reason: '' });
  }
}

type Route = (url: string, init?: RequestInit) => Response | Promise<Response>;

/** Fake deps: sockets are recorded in order, fetch is answered by the route function, randomness is fixed. */
export function fakeDeps(route: Route, random = 0.5) {
  const sockets: FakeSocket[] = [];
  const calls: { url: string; init?: RequestInit }[] = [];
  const deps: Deps = {
    fetch: (async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input);
      calls.push({ url, init });
      return route(url, init);
    }) as typeof fetch,
    WebSocket: class extends FakeSocket {
      constructor(url: string) {
        super(url);
        sockets.push(this);
      }
    },
    random: () => random,
  };
  return { deps, sockets, calls };
}

export function recordingSink() {
  const messages: NormalizedChatMessage[] = [];
  const statuses: { status: string; detail: string | null }[] = [];
  const saved: Record<string, unknown>[] = [];
  const sink: Sink = {
    messages: (batch) => messages.push(...batch),
    status: (status, detail) => statuses.push({ status, detail }),
    saveConfig: (patch) => saved.push(patch),
  };
  return { sink, messages, statuses, saved, last: () => statuses.at(-1) };
}

export const json = (body: unknown, status = 200) => Response.json(body, { status });
