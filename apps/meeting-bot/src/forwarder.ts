import type { NormalizedChatMessage } from '@meetdo/shared';

export interface ForwarderOptions {
  /** Full ingest URL: {meetdo}/api/events/{eventId}/ingest */
  url: string;
  token: string;
  fetch?: typeof fetch;
  batchMs?: number;
  /** The ingest schema accepts at most 1000 messages per request. */
  maxBatch?: number;
  /** Messages kept while meetdo is unreachable; the oldest are dropped past this. */
  maxQueue?: number;
  /** Called once when meetdo rejects the token or event; forwarding stops. */
  onFatal(err: Error): void;
  log?(line: string): void;
}

/** Batches chat messages (~500ms), dedupes by message id and retries failed posts with backoff. */
export class Forwarder {
  forwarded = 0;
  lastSentAt: number | null = null;
  private queue: NormalizedChatMessage[] = [];
  private seen = new Set<string>();
  private timer: ReturnType<typeof setTimeout> | undefined;
  private inflight: Promise<boolean> | null = null;
  private retryMs = 0;
  private stopped = false;
  private readonly o: Required<Omit<ForwarderOptions, 'log'>> & Pick<ForwarderOptions, 'log'>;

  constructor(opts: ForwarderOptions) {
    this.o = { fetch: globalThis.fetch, batchMs: 500, maxBatch: 500, maxQueue: 10_000, ...opts };
  }

  get pending() {
    return this.queue.length;
  }

  /** Queues a message. Returns false for a duplicate. */
  push(msg: NormalizedChatMessage): boolean {
    if (this.stopped) return false;
    const key = msg.platformMessageId ?? `${msg.senderName}\n${msg.sentAt}\n${msg.text}`;
    if (this.seen.has(key)) return false;
    this.seen.add(key);
    if (this.seen.size > 20_000) this.seen.delete(this.seen.values().next().value!);
    this.queue.push(msg);
    if (this.queue.length > this.o.maxQueue) {
      this.queue.splice(0, this.queue.length - this.o.maxQueue);
      this.o.log?.(`queue full: dropped oldest messages, keeping ${this.o.maxQueue}`);
    }
    this.schedule();
    return true;
  }

  /** Sends whatever is queued now (used on shutdown). Resolves when the queue is empty or a send fails. */
  async flush(): Promise<void> {
    while (this.queue.length && !this.stopped) {
      if (!(await (this.inflight ?? this.send()))) return;
    }
  }

  private schedule() {
    if (this.timer || this.inflight || this.stopped || !this.queue.length) return;
    this.timer = setTimeout(() => void this.send(), this.retryMs || this.o.batchMs);
  }

  private send(): Promise<boolean> {
    clearTimeout(this.timer);
    this.timer = undefined;
    this.inflight = this.post().finally(() => {
      this.inflight = null;
      this.schedule();
    });
    return this.inflight;
  }

  private async post(): Promise<boolean> {
    const batch = this.queue.slice(0, this.o.maxBatch);
    try {
      const res = await this.o.fetch(this.o.url, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${this.o.token}` },
        body: JSON.stringify({ messages: batch }),
        signal: AbortSignal.timeout(15_000),
      });
      const status = res.status;
      if (res.ok) {
        this.queue.splice(0, batch.length);
        this.forwarded += batch.length;
        this.lastSentAt = Date.now();
        this.retryMs = 0;
        return true;
      }
      const body = await res.text().catch(() => '');
      if (status === 401 || status === 403 || status === 404) {
        this.stopped = true;
        this.o.onFatal(
          new Error(
            `meetdo rejected the ingest request (${status}${body ? `: ${body.slice(0, 200)}` : ''}). The chat source may have been removed or sent again.`,
          ),
        );
        return false;
      }
      if (status === 400) {
        // Retrying a payload the server considers invalid cannot succeed; drop it and move on.
        this.queue.splice(0, batch.length);
        this.o.log?.(
          `meetdo rejected ${batch.length} message(s) as invalid: ${body.slice(0, 200)}`,
        );
        return true;
      }
      throw new Error(`HTTP ${status}`);
    } catch (err) {
      this.retryMs = Math.min(30_000, this.retryMs ? this.retryMs * 2 : 1000);
      this.o.log?.(
        `ingest failed (${err instanceof Error ? err.message : String(err)}); retrying ${batch.length} message(s) in ${this.retryMs / 1000}s`,
      );
      return false;
    }
  }
}
