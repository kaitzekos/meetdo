import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { isIP } from 'node:net';
import path from 'node:path';

function int(value: string | undefined, fallback: number): number {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

const dataDir = path.resolve(process.env.DATA_DIR ?? './data');
mkdirSync(dataDir, { recursive: true });

/** APP_SECRET encrypts connector secrets. Generated and kept in the data dir when not set. */
function loadSecret(): string {
  if (process.env.APP_SECRET) return process.env.APP_SECRET;
  const file = path.join(dataDir, 'app-secret');
  if (existsSync(file)) return readFileSync(file, 'utf8').trim();
  const secret = randomBytes(32).toString('base64url');
  writeFileSync(file, secret, { mode: 0o600 });
  return secret;
}

/**
 * TRUST_PROXY: unset/false = use the socket address; true = trust every hop (only behind a proxy you control);
 * a number = trust that many hops; otherwise a comma list of proxy IPs/CIDRs.
 */
export function trustProxy(value: string | undefined): boolean | string[] | ((addr: string, hop: number) => boolean) {
  if (!value || value === 'false') return false;
  if (value === 'true') return true;
  if (/^\d+$/.test(value)) {
    const hops = Number(value);
    return (_addr, hop) => hop < hops;
  }
  const list = value.split(',').map((v) => v.trim()).filter(Boolean);
  for (const entry of list) {
    const [ip, prefix] = entry.split('/');
    const family = isIP(ip ?? '');
    const prefixOk = prefix === undefined || (/^\d+$/.test(prefix) && Number(prefix) <= (family === 6 ? 128 : 32));
    if (!family || !prefixOk) throw new Error(`TRUST_PROXY: "${entry}" is not an IP address or CIDR range`);
  }
  return list;
}

/** BOT_RUNNER: where meeting bots run. off (default), worker (a meetdo bot worker at BOT_WORKER_URL) or fly (Fly Machines). */
export function botRunner(value: string | undefined): 'off' | 'worker' | 'fly' {
  const v = value?.trim() || 'off';
  if (v === 'off' || v === 'worker' || v === 'fly') return v;
  throw new Error(`BOT_RUNNER: "${v}" must be off, worker or fly`);
}

const publicUrl = process.env.PUBLIC_URL?.replace(/\/$/, '') ?? null;

export const config = {
  port: int(process.env.PORT, 3000),
  host: process.env.HOST ?? '0.0.0.0',
  dataDir,
  dbFile: process.env.DB_FILE ?? path.join(dataDir, 'meetdo.db'),
  appSecret: loadSecret(),
  createPassword: process.env.CREATE_PASSWORD || null,
  eventTtlDays: int(process.env.EVENT_TTL_DAYS, 30),
  publicUrl,
  /** The dashboard's "Share publicly" button (a Cloudflare quick tunnel). Off when PUBLIC_URL is set or PUBLIC_SHARE=off. */
  shareEnabled: !process.env.PUBLIC_URL && process.env.PUBLIC_SHARE !== 'off',
  anthropicModel: process.env.ANTHROPIC_MODEL ?? 'claude-opus-5-5',
  aiEnabled: Boolean(process.env.ANTHROPIC_API_KEY) && process.env.AI_MATCHING !== 'off',
  webDist: process.env.WEB_DIST ?? path.resolve(import.meta.dirname, '../../web/dist'),
  trustProxy: trustProxy(process.env.TRUST_PROXY),
  isProduction: process.env.NODE_ENV === 'production',
  botRunner: botRunner(process.env.BOT_RUNNER),
  botWorkerUrl: process.env.BOT_WORKER_URL?.replace(/\/+$/, '') || null,
  botWorkerSecret: process.env.BOT_WORKER_SECRET || null,
  /** Bots that may be in meetings at once, across all events. */
  maxBots: int(process.env.MAX_BOTS, 2),
  /**
   * The address bots use to send chat back (inside Docker Compose, http://meetdo:3000). When neither this nor
   * PUBLIC_URL is set, bots use http://127.0.0.1 with the port meetdo really listens on (see botCallbackBase),
   * which can differ from PORT when another app already holds it.
   */
  botCallbackUrl: process.env.BOT_CALLBACK_URL?.replace(/\/+$/, '') || publicUrl,
  /** BOT_RUNNER=fly: one Fly Machine per bot, in the Fly app BOT_FLY_APP, created with FLY_API_TOKEN. */
  fly: {
    apiToken: process.env.FLY_API_TOKEN || null,
    app: process.env.BOT_FLY_APP || null,
    image: process.env.BOT_IMAGE || 'ghcr.io/kaitzekos/meetdo-bot:latest',
    region: process.env.BOT_FLY_REGION || process.env.FLY_REGION || null,
    memoryMb: int(process.env.BOT_MEMORY_MB, 2048),
    /** Passed to each bot Machine, for Zoom meetings. */
    zoomSdkKey: process.env.ZOOM_SDK_KEY || null,
    zoomSdkSecret: process.env.ZOOM_SDK_SECRET || null,
  },
};
export type Config = typeof config;

/** Where bots send chat and status, read when a bot is sent so it follows a port that moved at startup. */
export const botCallbackBase = (c: Pick<Config, 'botCallbackUrl' | 'port'>) =>
  c.botCallbackUrl ?? `http://127.0.0.1:${c.port}`;
