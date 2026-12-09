import type { Config } from './config';
import type { Db } from './db';

export type Role = 'admin' | 'operator';

/** Where services publish live updates. Socket.IO implements it; tests use a recorder. */
export interface Broadcaster {
  /** Everyone in the event: audience, presenter, operators. */
  toEvent(eventId: string, type: string, payload: unknown): void;
  /** Only admin and operator dashboards of the event. */
  toStaff(eventId: string, type: string, payload: unknown): void;
  /** Drops every staff connection of the event; dashboards reconnect, and only still-valid links get back in. */
  disconnectStaff?(eventId: string): void;
}

export interface AppContext {
  db: Db;
  config: Config;
  bus: Broadcaster;
  now: () => number;
}

export const silentBroadcaster: Broadcaster = { toEvent() {}, toStaff() {} };
