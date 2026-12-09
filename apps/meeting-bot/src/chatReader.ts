import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { Page } from 'playwright';

/**
 * The browser extension's chat readers, reused as they are: none of these files use extension APIs.
 * Selectors for Meet and Teams therefore live in one place for both the extension and the bot.
 * EXTENSION_DIR points at apps/extension (the Docker image copies it next to the bot).
 */
const extensionDir =
  process.env.EXTENSION_DIR ?? path.resolve(import.meta.dirname, '../../extension');

export interface ReadMessage {
  platformMessageId: string;
  senderName: string;
  text: string;
  sentAt: number;
}

function readerScript(platformId: string): string {
  const files = ['src/dom.js', `platforms/${platformId}.js`, 'src/capture.js'];
  const sources = files.map((f) => readFileSync(path.join(extensionDir, f), 'utf8'));
  // Same loop as the extension's content.js: keep a capture on the chat panel, which the app
  // unmounts whenever the chat is closed. What is on screen when the bot first finds the panel
  // was said before it joined and is skipped; a reopened panel sends what it has not seen.
  const bridge = `(() => {
  if (window.top !== window || globalThis.meetdo.botReader) return;
  const ns = globalThis.meetdo;
  ns.botReader = true;
  const platform = ns.platforms.find((p) => p.id === ${JSON.stringify(platformId)});
  const dedupe = ns.createDeduper();
  let panel = null, capture = null, once = false;
  setInterval(() => {
    const next = platform.findPanel(document);
    if (next && next === panel && next.isConnected) return;
    capture?.stop();
    capture = null;
    panel = next?.isConnected ? next : null;
    if (!panel) return;
    capture = ns.createCapture({ platform, panel, dedupe, emitExisting: once, onMessages: (m) => window.meetdoChat(m) });
    once = true;
  }, 1000);
})();`;
  return [...sources, bridge].join('\n;\n');
}

/** Starts reading `platformId`'s chat panel in every page load of `page`; messages go to onMessages. */
export async function installChatReader(
  page: Page,
  platformId: 'meet' | 'teams',
  onMessages: (messages: ReadMessage[]) => void,
): Promise<void> {
  await page.exposeFunction('meetdoChat', (messages: ReadMessage[]) => {
    if (Array.isArray(messages)) onMessages(messages);
  });
  await page.addInitScript({ content: readerScript(platformId) });
}
