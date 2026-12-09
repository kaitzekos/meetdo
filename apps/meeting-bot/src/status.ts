import type { BotState } from '@meetdo/shared';

export interface StatusReporter {
  report(state: BotState, detail?: string): Promise<void>;
}

/**
 * Posts the bot's steps to meetdo. A report that fails is retried a few times; a newer report
 * replaces an older one still waiting, since only the latest step matters.
 */
export function createStatusReporter(opts: {
  url: string;
  token: string;
  fetch?: typeof fetch;
  log?(line: string): void;
  retries?: number;
  retryMs?: number;
}): StatusReporter {
  const doFetch = opts.fetch ?? globalThis.fetch;
  let latest = 0;
  return {
    async report(state, detail) {
      const mine = ++latest;
      opts.log?.(`status: ${state}${detail ? ` (${detail})` : ''}`);
      const tries = (opts.retries ?? 3) + 1;
      for (let i = 0; i < tries && mine === latest; i++) {
        try {
          const res = await doFetch(opts.url, {
            method: 'POST',
            headers: { 'content-type': 'application/json', authorization: `Bearer ${opts.token}` },
            body: JSON.stringify(detail ? { state, detail: detail.slice(0, 500) } : { state }),
            signal: AbortSignal.timeout(10_000),
          });
          // 4xx will not get better by retrying (the source was removed or sent again).
          if (res.ok || (res.status >= 400 && res.status < 500)) return;
        } catch {
          // network trouble: retry
        }
        await new Promise((r) => setTimeout(r, (opts.retryMs ?? 1000) * 2 ** i));
      }
    },
  };
}
