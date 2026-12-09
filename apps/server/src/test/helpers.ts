import { config } from '../config';
import type { AppContext, Broadcaster } from '../context';
import { openDb } from '../db';

export interface Recorded {
  scope: 'event' | 'staff';
  eventId: string;
  type: string;
  payload: unknown;
}

export function testContext(start = 1_700_000_000_000) {
  let t = start;
  const sent: Recorded[] = [];
  const bus: Broadcaster = {
    toEvent: (eventId, type, payload) => sent.push({ scope: 'event', eventId, type, payload }),
    toStaff: (eventId, type, payload) => sent.push({ scope: 'staff', eventId, type, payload }),
  };
  const ctx: AppContext = { db: openDb(':memory:'), config, bus, now: () => t };
  return { ctx, sent, advance: (ms: number) => (t += ms), at: () => t };
}
