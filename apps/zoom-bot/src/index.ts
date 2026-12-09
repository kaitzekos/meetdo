import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { chromium, type Browser } from 'playwright';
import { mapSdkChat, type SdkChatPayload } from './chat.ts';
import { ConfigError, loadConfig, type BotConfig } from './config.ts';
import { Forwarder } from './forwarder.ts';
import { renderPage } from './page.ts';
import { meetingSdkSignature } from './signature.ts';

const log = (line: string) => console.log(`${new Date().toISOString()} [zoom-bot] ${line}`);

function configOrExit(): BotConfig {
  try {
    return loadConfig(process.env);
  } catch (err) {
    if (!(err instanceof ConfigError)) throw err;
    console.error(`[zoom-bot] Configuration problem:\n${err.message}`);
    process.exit(2);
  }
}
const cfg = configOrExit();

let browser: Browser | undefined;
let exiting = false;
async function shutdown(code: number, why: string) {
  if (exiting) return;
  exiting = true;
  (code ? console.error : log)(code ? `[zoom-bot] ${why}` : why);
  const within = (p: Promise<unknown>, ms: number) =>
    Promise.race([p.catch(() => {}), new Promise((r) => setTimeout(r, ms))]);
  await within(forwarder.flush(), 10_000);
  // The page sets leaveOnPageUnload, so closing the browser leaves the meeting.
  await within(browser?.close() ?? Promise.resolve(), 5_000);
  server.close();
  process.exit(code);
}

const forwarder = new Forwarder({
  url: `${cfg.meetdoUrl}/api/events/${encodeURIComponent(cfg.eventId)}/ingest`,
  token: cfg.ingestToken,
  log,
  onFatal: (err) => void shutdown(1, err.message),
});

// Serve the join page from localhost: a secure context, which the SDK's media stack needs.
const html = renderPage({
  sdkVersion: cfg.sdkVersion,
  signature: meetingSdkSignature({
    sdkKey: cfg.sdkKey,
    sdkSecret: cfg.sdkSecret,
    meetingNumber: cfg.meetingNumber,
    role: 0,
  }),
  meetingNumber: cfg.meetingNumber,
  password: cfg.passcode,
  userName: cfg.botName,
  userEmail: cfg.panelistEmail,
  tk: cfg.panelistTk,
  zak: cfg.zak,
  obfToken: cfg.obfToken,
});
const server = createServer((_req, res) => {
  res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
  res.end(html);
});
await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
const port = (server.address() as AddressInfo).port;

async function launch(): Promise<Browser> {
  const args = [
    '--use-fake-ui-for-media-stream',
    '--use-fake-device-for-media-stream',
    '--autoplay-policy=no-user-gesture-required',
  ];
  const order = cfg.browser ? [cfg.browser] : ['chromium', 'chrome', 'msedge'];
  const errors: string[] = [];
  for (const name of order) {
    try {
      const b = await chromium.launch({
        headless: cfg.headless,
        args,
        channel: name === 'chromium' ? undefined : name,
      });
      log(`browser: ${name} ${b.version()}`);
      return b;
    } catch (err) {
      errors.push(`${name}: ${(err instanceof Error ? err.message : String(err)).split('\n')[0]}`);
    }
  }
  throw new Error(
    `No usable browser. Install one with "npx playwright install chromium" or set ZOOM_BOT_BROWSER.\n${errors.join('\n')}`,
  );
}

/** Printed with join failures: these are config or account problems that a restart will not fix. */
const AUTH_HINT =
  'Check ZOOM_SDK_KEY/ZOOM_SDK_SECRET, ZOOM_MEETING_NUMBER and ZOOM_PASSCODE. The Meeting SDK app must belong to the ' +
  "webinar host's own Zoom account, or the join needs ZOOM_OBF_TOKEN (or ZOOM_ZAK).";

let selfUserId: number | undefined;
let joinedAt: number | undefined;

try {
  browser = await launch();
} catch (err) {
  await shutdown(1, err instanceof Error ? err.message : String(err));
}
const tab = await browser!.newPage();
await tab.exposeFunction('meetdoChat', (payload: SdkChatPayload) => {
  const msg = mapSdkChat(payload, { selfUserId, meetingNumber: cfg.meetingNumber });
  if (msg) forwarder.push(msg);
});
await tab.exposeFunction('meetdoStatus', (kind: string, detail: string) => {
  if (kind === 'joined') {
    const me = JSON.parse(detail) as { userId?: number; userRole?: number };
    selfUserId = me.userId ?? undefined;
    joinedAt = Date.now();
    log(
      `joined ${cfg.meetingNumber} as "${cfg.botName}" (user ${me.userId}, role ${me.userRole}); forwarding chat to ${cfg.meetdoUrl}`,
    );
  } else if (kind === 'join-failed') {
    void shutdown(1, `Zoom refused the join: ${detail}\n${AUTH_HINT}`);
  } else if (kind === 'fatal') {
    void shutdown(1, detail);
  } else if (kind === 'connection') {
    log(`connection: ${detail}`);
    // Closed after joining means the meeting ended or the bot was removed.
    if (detail === 'Closed' && joinedAt) void shutdown(0, 'meeting closed, exiting');
  } else {
    log(`${kind}: ${detail}`);
  }
});
tab.on('crash', () => void shutdown(1, 'browser page crashed'));
tab.on('console', (m) => {
  if (m.type() === 'error') log(`page console: ${m.text().slice(0, 300)}`);
});

process.on('SIGINT', () => void shutdown(0, 'SIGINT, leaving'));
process.on('SIGTERM', () => void shutdown(0, 'SIGTERM, leaving'));

log(
  `joining Zoom ${cfg.meetingNumber} with Meeting SDK ${cfg.sdkVersion}${cfg.panelistEmail ? ` as panelist ${cfg.panelistEmail}` : ''}`,
);
await tab.goto(`http://localhost:${port}/`);

// Give up if the join neither succeeds nor fails within two minutes (waiting room, host not started, ...).
setTimeout(() => {
  if (!joinedAt)
    void shutdown(
      1,
      'Not in the webinar after 2 minutes. Is it started, and is the bot admitted (waiting room)?',
    );
}, 120_000).unref();

setInterval(() => {
  const last = forwarder.lastSentAt
    ? `${Math.round((Date.now() - forwarder.lastSentAt) / 1000)}s ago`
    : 'never';
  log(
    `health: ${joinedAt ? 'in meeting' : 'joining'}, forwarded ${forwarder.forwarded}, pending ${forwarder.pending}, last send ${last}`,
  );
}, 60_000).unref();
