import type { NormalizedChatMessage } from '@meetdo/shared';
import type { AppContext } from '../context';
import { rawMessages } from '../db/schema';
import { getEvent, touchEvent } from '../events/service';
import { newId, sha256 } from '../lib/crypto';
import { normalizeName } from '../domain/names';

export type RawMessage = typeof rawMessages.$inferSelect;
type EventRow = NonNullable<ReturnType<typeof getEvent>>;

/**
 * A router looks at a freshly stored chat message and may act on it.
 * Return true to consume it so later routers skip it. Routers run in registration order.
 */
export type IngestRouter = (ctx: AppContext, event: EventRow, msg: RawMessage) => boolean;

const routers: { name: string; route: IngestRouter }[] = [];

export function registerIngestRouter(name: string, route: IngestRouter, opts: { first?: boolean } = {}): void {
  if (routers.some((r) => r.name === name)) return;
  if (opts.first) routers.unshift({ name, route });
  else routers.push({ name, route });
}

export function senderIdentity(m: NormalizedChatMessage): { key: string; strength: 'id' | 'email' | 'name' } {
  // The meetdo audience page sends a device id the browser chose itself: it dedupes, but it is not a verified identity.
  if (m.connector === 'meetdo' && m.senderId) return { key: `device:${m.senderId}`, strength: 'name' };
  if (m.senderId) return { key: `id:${m.connector}:${m.senderId}`, strength: 'id' };
  if (m.senderEmail) return { key: `email:${m.senderEmail.trim().toLowerCase()}`, strength: 'email' };
  // Names are only unique within one platform: "Alex" on YouTube and "Alex" on Twitch are two people.
  return { key: `name:${m.connector}:${normalizeName(m.senderName) || m.senderName}`, strength: 'name' };
}

export interface IngestResult {
  accepted: number;
  duplicates: number;
}

/** Stores messages idempotently (replays add nothing) and routes each new one. */
export function ingestMessages(ctx: AppContext, eventId: string, messages: NormalizedChatMessage[]): IngestResult {
  const event = getEvent(ctx, eventId);
  if (!event) throw new Error('Event not found');
  let accepted = 0;
  let duplicates = 0;
  const stored: RawMessage[] = [];
  const receivedAt = ctx.now();

  ctx.db.transaction((tx) => {
    for (const m of messages) {
      const who = senderIdentity(m);
      const row: RawMessage = {
        id: newId(),
        eventId,
        connector: m.connector,
        dedupeKey: m.platformMessageId ?? sha256(`${who.key}|${m.sentAt}|${m.text}`),
        senderKey: who.key,
        senderName: m.senderName,
        senderEmail: m.senderEmail ?? null,
        identityStrength: who.strength,
        text: m.text,
        sentAt: m.sentAt,
        receivedAt,
      };
      const res = tx.insert(rawMessages).values(row).onConflictDoNothing().run();
      if (res.changes === 1) {
        accepted++;
        stored.push(row);
      } else duplicates++;
    }
  });

  for (const msg of stored) {
    for (const r of routers) {
      try {
        if (r.route(ctx, event, msg)) break;
      } catch (err) {
        console.error(`[ingest] router ${r.name} failed`, err);
      }
    }
  }
  if (accepted) touchEvent(ctx, eventId);
  return { accepted, duplicates };
}
