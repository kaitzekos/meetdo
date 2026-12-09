import { and, eq } from 'drizzle-orm';
import type { AppContext } from '../context';
import { connectors } from '../db/schema';
import { decryptJson, encryptJson, newId, newToken, safeEqualHash, sha256 } from '../lib/crypto';

export type ConnectorRow = typeof connectors.$inferSelect;

export interface ConnectorView {
  id: string;
  kind: string;
  label: string;
  enabled: boolean;
  status: string;
  statusDetail: string | null;
  lastMessageAt: number | null;
  createdAt: number;
  /** Non-secret config keys, for display. */
  publicConfig: Record<string, unknown>;
}

const SECRET_KEYS = /secret|token|key|password|clientSecret/i;

export function viewOf(ctx: AppContext, row: ConnectorRow): ConnectorView {
  const cfg = readConfig<Record<string, unknown>>(ctx, row);
  const publicConfig = Object.fromEntries(Object.entries(cfg).filter(([k]) => !SECRET_KEYS.test(k)));
  return {
    id: row.id,
    kind: row.kind,
    label: row.label,
    enabled: row.enabled,
    status: row.status,
    statusDetail: row.statusDetail,
    lastMessageAt: row.lastMessageAt,
    createdAt: row.createdAt,
    publicConfig,
  };
}

export function readConfig<T>(ctx: AppContext, row: ConnectorRow): T {
  return decryptJson<T>(ctx.config.appSecret, row.config);
}

export function createConnector(ctx: AppContext, eventId: string, kind: string, label: string, config: Record<string, unknown>) {
  const ingestToken = newToken();
  const row: ConnectorRow = {
    id: newId(),
    eventId,
    kind,
    label,
    config: encryptJson(ctx.config.appSecret, config),
    ingestTokenHash: sha256(ingestToken),
    enabled: true,
    lastMessageAt: null,
    status: 'idle',
    statusDetail: null,
    createdAt: ctx.now(),
  };
  ctx.db.insert(connectors).values(row).run();
  ctx.bus.toStaff(eventId, 'connectors:changed', listConnectors(ctx, eventId));
  return { connector: viewOf(ctx, row), ingestToken };
}

export function updateConnector(ctx: AppContext, id: string, patch: { label?: string; enabled?: boolean; config?: Record<string, unknown> }) {
  const row = getConnector(ctx, id);
  if (!row) throw Object.assign(new Error('Connector not found'), { status: 404 });
  const next: Partial<ConnectorRow> = {};
  if (patch.label !== undefined) next.label = patch.label;
  if (patch.enabled !== undefined) next.enabled = patch.enabled;
  if (patch.config) next.config = encryptJson(ctx.config.appSecret, { ...readConfig<Record<string, unknown>>(ctx, row), ...patch.config });
  ctx.db.update(connectors).set(next).where(eq(connectors.id, id)).run();
  ctx.bus.toStaff(row.eventId, 'connectors:changed', listConnectors(ctx, row.eventId));
}

export const getConnector = (ctx: AppContext, id: string) => ctx.db.select().from(connectors).where(eq(connectors.id, id)).get();

export const listConnectors = (ctx: AppContext, eventId: string): ConnectorView[] =>
  ctx.db.select().from(connectors).where(eq(connectors.eventId, eventId)).all().map((r) => viewOf(ctx, r));

export function deleteConnector(ctx: AppContext, id: string) {
  const row = getConnector(ctx, id);
  if (!row) return;
  ctx.db.delete(connectors).where(eq(connectors.id, id)).run();
  ctx.bus.toStaff(row.eventId, 'connectors:changed', listConnectors(ctx, row.eventId));
}

/** Replaces a connector's ingest token and returns the new one. Anything holding the old token is locked out. */
export function issueIngestToken(ctx: AppContext, id: string): string {
  const token = newToken();
  ctx.db.update(connectors).set({ ingestTokenHash: sha256(token) }).where(eq(connectors.id, id)).run();
  return token;
}

/** Whether `token` is this connector's ingest token. */
export function tokenMatches(row: ConnectorRow, token: string | null): boolean {
  return Boolean(token && row.ingestTokenHash && safeEqualHash(token, row.ingestTokenHash));
}

/** Finds the enabled connector of this event that a push token belongs to. */
export function connectorForToken(ctx: AppContext, eventId: string, token: string | null): ConnectorRow | undefined {
  if (!token) return undefined;
  return ctx.db
    .select()
    .from(connectors)
    .where(and(eq(connectors.eventId, eventId), eq(connectors.enabled, true)))
    .all()
    .find((c) => c.ingestTokenHash && safeEqualHash(token, c.ingestTokenHash));
}

export function setStatus(ctx: AppContext, id: string, status: string, detail: string | null = null, gotMessage = false) {
  const row = getConnector(ctx, id);
  if (!row) return;
  const patch: Partial<ConnectorRow> = { status, statusDetail: detail };
  if (gotMessage) patch.lastMessageAt = ctx.now();
  const changed = row.status !== status || row.statusDetail !== detail;
  ctx.db.update(connectors).set(patch).where(eq(connectors.id, id)).run();
  if (changed || gotMessage) ctx.bus.toStaff(row.eventId, 'connectors:status', viewOf(ctx, { ...row, ...patch }));
}

/** Marks enabled connectors as quiet when no message has arrived for a while. */
export function checkQuietConnectors(ctx: AppContext, quietMs = 60_000) {
  const rows = ctx.db.select().from(connectors).where(eq(connectors.enabled, true)).all();
  for (const r of rows) {
    if (r.status === 'receiving' && r.lastMessageAt && ctx.now() - r.lastMessageAt > quietMs) {
      setStatus(ctx, r.id, 'quiet', `No messages for ${Math.round((ctx.now() - r.lastMessageAt) / 1000)}s`);
    }
  }
}
