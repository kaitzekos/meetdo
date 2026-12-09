import type { AppContext } from '../context';

export type ActivityModule = 'nominations' | 'qa' | 'polls' | 'quiz';

const pending = new Map<string, { count: number }>();

/**
 * Tells staff dashboards that something new arrived (a nomination, question, vote or quiz answer), so the
 * tab can show a count. Batched per event and module: a chat flood sends one message every 300ms, not one each.
 */
export function noteActivity(ctx: AppContext, eventId: string, module: ActivityModule): void {
  const key = `${eventId}:${module}`;
  const entry = pending.get(key);
  if (entry) {
    entry.count += 1;
    return;
  }
  const fresh = { count: 1 };
  pending.set(key, fresh);
  setTimeout(() => {
    pending.delete(key);
    ctx.bus.toStaff(eventId, 'activity', { module, count: fresh.count });
  }, 300).unref?.();
}
