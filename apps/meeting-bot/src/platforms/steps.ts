import type { Locator, Page } from 'playwright';

/** The meeting turned the bot away: the operator needs to do something, so it is not retried. */
export class BotRefused extends Error {}

/**
 * Waits until one of the locators is visible and returns its key. Rejects after `timeoutMs`, or
 * when `signal` aborts.
 */
export async function firstVisible<K extends string>(
  options: Record<K, Locator>,
  timeoutMs: number,
  signal?: AbortSignal,
): Promise<K> {
  const keys = Object.keys(options) as K[];
  const abort = new Promise<never>((_, reject) => {
    if (signal?.aborted) reject(signal.reason);
    signal?.addEventListener('abort', () => reject(signal.reason), { once: true });
  });
  const waits = keys.map((k) =>
    options[k]
      .first()
      .waitFor({ state: 'visible', timeout: timeoutMs })
      .then(() => k),
  );
  try {
    return await Promise.race([Promise.any(waits), abort]);
  } catch (err) {
    if (err instanceof AggregateError)
      throw new Error(`timed out after ${timeoutMs / 1000}s`, { cause: err });
    throw err;
  }
}

/** Clicks the first match if it shows up within `timeoutMs`. Returns whether it clicked. */
export async function clickIfShown(locator: Locator, timeoutMs: number): Promise<boolean> {
  try {
    await locator.first().waitFor({ state: 'visible', timeout: timeoutMs });
    await locator.first().click({ timeout: 5_000 });
    return true;
  } catch {
    return false;
  }
}

export const isShown = (locator: Locator) =>
  locator
    .first()
    .isVisible()
    .catch(() => false);

/**
 * Resolves with a reason once `inMeeting` has been gone for two checks in a row (the call ended,
 * or the bot was removed). Calls `keepUp` on every check, for example to reopen a closed chat panel.
 */
export async function waitUntilGone(
  page: Page,
  inMeeting: Locator,
  endReasons: Locator,
  signal: AbortSignal,
  keepUp: () => Promise<void> = async () => {},
  everyMs = 3_000,
): Promise<string> {
  let misses = 0;
  while (!signal.aborted) {
    if (page.isClosed()) return 'The browser page closed.';
    if (await isShown(inMeeting)) {
      misses = 0;
      await keepUp().catch(() => {});
    } else if (++misses >= 2) {
      const reason = await endReasons
        .first()
        .textContent({ timeout: 1_000 })
        .catch(() => null);
      return reason?.trim() || 'The meeting ended or the bot was removed.';
    }
    await new Promise((r) => setTimeout(r, everyMs));
  }
  return 'Removed from meetdo.';
}
