import { asc, eq, inArray } from 'drizzle-orm';
import type { CreatedEvent } from '@meetdo/shared';
import type { AppContext } from '../../context';
import { events, nominationRounds, nomineeAliases, nominees } from '../../db/schema';
import { createEvent, getEvent, readSettings } from '../../events/service';
import { newId } from '../../lib/crypto';

const TITLE_MAX = 120;

export const copyTitle = (title: string) => `${title.slice(0, TITLE_MAX - ' (copy)'.length).trimEnd()} (copy)`;

/**
 * A new event with the same settings and every nominations round's category, nominees and aliases,
 * each round back in draft with no submissions. Chat sources, messages, results and Q&A are not copied.
 */
export function duplicateEvent(ctx: AppContext, sourceId: string, title?: string): CreatedEvent | null {
  const source = getEvent(ctx, sourceId);
  if (!source) return null;
  return ctx.db.transaction((tx) => {
    const created = createEvent(ctx, title?.trim() || copyTitle(source.title));
    tx.update(events).set({ settings: JSON.stringify(readSettings(source)) }).where(eq(events.id, created.id)).run();

    const now = ctx.now();
    const rounds = tx
      .select()
      .from(nominationRounds)
      .where(eq(nominationRounds.eventId, sourceId))
      .orderBy(asc(nominationRounds.position), asc(nominationRounds.createdAt))
      .all();
    for (const round of rounds) {
      const roundId = newId();
      tx.insert(nominationRounds)
        .values({ id: roundId, eventId: created.id, category: round.category, state: 'draft', position: round.position, createdAt: now })
        .run();
      const people = tx.select().from(nominees).where(eq(nominees.roundId, round.id)).orderBy(asc(nominees.createdAt)).all();
      if (!people.length) continue;
      const idMap = new Map<string, string>();
      for (const n of people) {
        const id = newId();
        idMap.set(n.id, id);
        tx.insert(nominees).values({ id, roundId, name: n.name, createdAt: now }).run();
      }
      const aliases = tx.select().from(nomineeAliases).where(inArray(nomineeAliases.nomineeId, [...idMap.keys()])).all();
      for (const a of aliases)
        tx.insert(nomineeAliases).values({ id: newId(), nomineeId: idMap.get(a.nomineeId)!, alias: a.alias, source: a.source }).run();
    }
    return created;
  });
}
