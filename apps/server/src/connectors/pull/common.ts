import type { NormalizedChatMessage } from '@meetdo/shared';

/** Where a pull driver sends chat and health. The module wires it to ingest and connector status. */
export interface Sink {
  messages(batch: NormalizedChatMessage[]): void;
  /** `detail` is a plain sentence the operator reads on the connector card. */
  status(status: 'connected' | 'quiet' | 'error', detail: string | null): void;
  /** Persists rotated credentials (merged into the stored config). */
  saveConfig(patch: Record<string, unknown>): void;
}

/** The parts of a WebSocket the drivers use, so tests can pass a fake. */
export interface SocketLike {
  send(data: string): void;
  close(code?: number, reason?: string): void;
  onopen: (() => void) | null;
  onmessage: ((ev: { data: unknown }) => void) | null;
  onclose: ((ev: { code: number; reason: string }) => void) | null;
  onerror: (() => void) | null;
}

export interface Deps {
  fetch: typeof fetch;
  WebSocket: new (url: string) => SocketLike;
  random: () => number;
}

export const defaultDeps: Deps = {
  fetch: (input, init) => fetch(input, init),
  WebSocket: globalThis.WebSocket as unknown as Deps['WebSocket'],
  random: Math.random,
};

export interface DriverHandle {
  stop(): void;
}

/**
 * Result of a "Test connection": `detail` is a plain sentence the operator reads.
 * `ok: null` means the details could not be tested without side effects (or before the event starts).
 */
export interface CheckResult {
  ok: boolean | null;
  detail: string;
}

/** A connection test gives up after this long, so the button never hangs. */
export const CHECK_TIMEOUT_MS = 10_000;

/** Exponential backoff with jitter: 50-100% of min(max, base * 2^attempt). */
export function backoffMs(
  attempt: number,
  random: () => number = Math.random,
  base = 1_000,
  max = 60_000,
): number {
  return Math.round(Math.min(max, base * 2 ** attempt) * (0.5 + random() / 2));
}

export const secs = (ms: number) =>
  ms >= 60_000 ? `${Math.round(ms / 60_000)} min` : `${Math.max(1, Math.round(ms / 1000))}s`;

/** Resolves after `ms`, or as soon as the signal aborts. */
export function delay(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal.aborted) return resolve();
    const done = () => {
      clearTimeout(t);
      signal.removeEventListener('abort', done);
      resolve();
    };
    const t = setTimeout(done, ms);
    signal.addEventListener('abort', done, { once: true });
  });
}

/** Trimmed non-empty string, else undefined. Dashboard fields arrive as strings and may be empty. */
export function str(v: unknown): string | undefined {
  if (typeof v === 'number' && Number.isFinite(v)) return String(v);
  return typeof v === 'string' && v.trim() ? v.trim() : undefined;
}

/** Fits a message into the ingest limits (text 2000, name 200). Returns null when there is no text. */
export function fit(m: NormalizedChatMessage): NormalizedChatMessage | null {
  const text = m.text.trim().slice(0, 2000);
  if (!text) return null;
  return { ...m, text, senderName: (m.senderName.trim() || 'Viewer').slice(0, 200) };
}

export function parseJson(data: unknown): Record<string, unknown> | null {
  try {
    const v = JSON.parse(String(data));
    return v && typeof v === 'object' ? (v as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/** Detaches handlers and closes, so a late close event cannot trigger a reconnect. */
export function drop(sock: SocketLike | null, code = 1000) {
  if (!sock) return;
  sock.onopen = sock.onmessage = sock.onclose = sock.onerror = null;
  try {
    sock.close(code);
  } catch {
    // already closed
  }
}

export const errText = (err: unknown) => (err instanceof Error ? err.message : String(err));
