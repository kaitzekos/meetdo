import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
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

export const config = {
  port: int(process.env.PORT, 3000),
  host: process.env.HOST ?? '0.0.0.0',
  dataDir,
  dbFile: process.env.DB_FILE ?? path.join(dataDir, 'meetdo.db'),
  appSecret: loadSecret(),
  createPassword: process.env.CREATE_PASSWORD || null,
  eventTtlDays: int(process.env.EVENT_TTL_DAYS, 30),
  publicUrl: process.env.PUBLIC_URL?.replace(/\/$/, '') ?? null,
  anthropicModel: process.env.ANTHROPIC_MODEL ?? 'claude-opus-5-5',
  aiEnabled: Boolean(process.env.ANTHROPIC_API_KEY) && process.env.AI_MATCHING !== 'off',
  webDist: process.env.WEB_DIST ?? path.resolve(import.meta.dirname, '../../web/dist'),
  isProduction: process.env.NODE_ENV === 'production',
};
export type Config = typeof config;
