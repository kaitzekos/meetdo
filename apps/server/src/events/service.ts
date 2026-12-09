import { and, eq, lt } from 'drizzle-orm';
import type { ActiveItem, CreatedEvent, EventPublic, EventSettings } from '@meetdo/shared';

export type { EventSettings };
import type { AppContext, Role } from '../context';
import { events } from '../db/schema';
import { newId, newToken, safeEqualHash, sha256, sixDigitCode } from '../lib/crypto';


export const defaultSettings: EventSettings = {
  qaModeration: false,
  requireName: false,
  chatToQa: false,
  chatToPolls: false,
  audienceNominations: true,
};

type EventRow = typeof events.$inferSelect;

export const toPublic = (e: EventRow): EventPublic => ({ id: e.id, code: e.code, title: e.title, createdAt: e.createdAt });

export function readActiveItem(e: EventRow): ActiveItem {
  if (!e.activeItem) return null;
  try {
    return JSON.parse(e.activeItem) as ActiveItem;
  } catch {
    return null;
  }
}

export function setActiveItem(ctx: AppContext, eventId: string, item: ActiveItem): void {
  ctx.db.update(events).set({ activeItem: item ? JSON.stringify(item) : null }).where(eq(events.id, eventId)).run();
  ctx.bus.toEvent(eventId, 'event:active', item);
}

export function readSettings(e: EventRow): EventSettings {
  try {
    return { ...defaultSettings, ...(JSON.parse(e.settings) as Partial<EventSettings>) };
  } catch {
    return defaultSettings;
  }
}

export function createEvent(ctx: AppContext, title: string): CreatedEvent {
  const adminToken = newToken();
  const operatorToken = newToken();
  const now = ctx.now();
  for (let attempt = 0; attempt < 20; attempt++) {
    const code = sixDigitCode();
    if (ctx.db.select({ id: events.id }).from(events).where(eq(events.code, code)).get()) continue;
    const row = {
      id: newId(),
      code,
      title,
      adminTokenHash: sha256(adminToken),
      operatorTokenHash: sha256(operatorToken),
      settings: JSON.stringify(defaultSettings),
      createdAt: now,
      lastActivityAt: now,
    };
    ctx.db.insert(events).values(row).run();
    return { id: row.id, code, title, createdAt: now, adminToken, operatorToken };
  }
  throw new Error('Could not allocate a unique event code');
}

/** Replaces the operator link. The old one stops working at once; the admin link is unchanged. */
export function resetOperatorToken(ctx: AppContext, eventId: string): string {
  const operatorToken = newToken();
  ctx.db.update(events).set({ operatorTokenHash: sha256(operatorToken) }).where(eq(events.id, eventId)).run();
  ctx.bus.disconnectStaff?.(eventId);
  return operatorToken;
}

export const getEvent = (ctx: AppContext, id: string) => ctx.db.select().from(events).where(eq(events.id, id)).get();
export const getEventByCode = (ctx: AppContext, code: string) =>
  ctx.db.select().from(events).where(eq(events.code, code)).get();

/** Returns the role a token grants for this event, or null. */
export function roleFor(e: EventRow, token: string | undefined | null): Role | null {
  if (!token) return null;
  if (safeEqualHash(token, e.adminTokenHash)) return 'admin';
  if (safeEqualHash(token, e.operatorTokenHash)) return 'operator';
  return null;
}

export function touchEvent(ctx: AppContext, eventId: string): void {
  ctx.db.update(events).set({ lastActivityAt: ctx.now() }).where(eq(events.id, eventId)).run();
}

/** Keeps a used event from expiring. At most one write a minute, since it runs on every staff request and audience join. */
export function markActive(ctx: AppContext, e: EventRow): void {
  if (ctx.now() - e.lastActivityAt > 60_000) touchEvent(ctx, e.id);
}

export function updateSettings(ctx: AppContext, eventId: string, patch: Partial<EventSettings>): EventSettings {
  const e = getEvent(ctx, eventId);
  if (!e) throw new Error('Event not found');
  const next = { ...readSettings(e), ...patch };
  ctx.db.update(events).set({ settings: JSON.stringify(next), lastActivityAt: ctx.now() }).where(eq(events.id, eventId)).run();
  ctx.bus.toEvent(eventId, 'event:settings', next);
  return next;
}

export function deleteEvent(ctx: AppContext, eventId: string): void {
  ctx.db.delete(events).where(eq(events.id, eventId)).run();
}

/** Deletes unpinned events idle for longer than the TTL. Returns how many were removed. */
export function cleanupIdleEvents(ctx: AppContext): number {
  const cutoff = ctx.now() - ctx.config.eventTtlDays * 86_400_000;
  const res = ctx.db.delete(events).where(and(eq(events.pinned, false), lt(events.lastActivityAt, cutoff))).run();
  return res.changes;
}
