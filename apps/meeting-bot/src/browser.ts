import { chromium, type Browser, type BrowserContext } from 'playwright';

export interface BrowserOptions {
  /** chromium (bundled), chrome or msedge. Unset: try them in that order. */
  channel?: string;
  headless: boolean;
  log(line: string): void;
}

/** Fake camera and mic, so permission prompts never block a join; the bot turns both off before joining. */
const ARGS = [
  '--use-fake-ui-for-media-stream',
  '--use-fake-device-for-media-stream',
  '--autoplay-policy=no-user-gesture-required',
  '--disable-dev-shm-usage',
];

export async function launchBrowser(o: BrowserOptions): Promise<Browser> {
  const order = o.channel ? [o.channel] : ['chromium', 'chrome', 'msedge'];
  const errors: string[] = [];
  for (const name of order) {
    try {
      const b = await chromium.launch({
        headless: o.headless,
        args: ARGS,
        channel: name === 'chromium' ? undefined : name,
      });
      o.log(`browser: ${name} ${b.version()}${o.headless ? ' (headless)' : ''}`);
      return b;
    } catch (err) {
      errors.push(`${name}: ${(err instanceof Error ? err.message : String(err)).split('\n')[0]}`);
    }
  }
  throw new Error(
    `No usable browser. Install one with "npx playwright install chromium" or set BOT_BROWSER.\n${errors.join('\n')}`,
  );
}

/**
 * A fresh, signed-out browser profile per bot, with an English UI because the join steps look for
 * English button names. The browser is not disguised: Google Meet checks for automated browsers and
 * refuses headless ones, so for Meet run the worker headed (BOT_HEADLESS=false, under Xvfb in Docker).
 */
export function newBotContext(browser: Browser): Promise<BrowserContext> {
  return browser.newContext({ locale: 'en-US', viewport: { width: 1280, height: 800 } });
}
