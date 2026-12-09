import type { ActiveItem, EventPublic, EventSettings } from '@meetdo/shared';

export type Role = 'admin' | 'operator';

/** The snapshot the server sends on every (re)connect. Modules read their own slice. */
export interface Hello {
  event: EventPublic;
  settings: EventSettings;
  activeItem: ActiveItem;
  role: Role | null;
  modules: Record<string, unknown>;
}
