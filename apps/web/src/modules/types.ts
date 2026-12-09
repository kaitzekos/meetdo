import type { LucideIcon } from 'lucide-react';
import type { ComponentType } from 'react';
import type { LiveEvent } from '../lib/socket';
import type { Hello, Role } from '../lib/types';

/** Everything a staff screen needs: the live socket, the latest snapshot and the token for API calls. */
export interface StaffSession {
  eventId: string;
  token: string;
  role: Role;
  live: LiveEvent;
  hello: Hello;
  /** Switch the dashboard to another tab (by id). */
  goTo(tab: string): void;
}

export interface AudienceSession {
  code: string;
  live: LiveEvent;
  hello: Hello;
  /** Optional display name the audience member chose on this device. */
  name: string;
}

/** A tab in the host dashboard. */
export interface AdminTab {
  id: string;
  label: string;
  icon: LucideIcon;
  order: number;
  adminOnly?: boolean;
  Component: ComponentType<{ session: StaffSession }>;
}

/** A block on the audience phone page. Return null when there is nothing to show. */
export interface AudiencePanel {
  id: string;
  order: number;
  Component: ComponentType<{ session: AudienceSession }>;
}

/**
 * A full-screen view for the presenter, shown when the event's active item names this module.
 * When nothing is active the first `fallback` view (lowest order) fills the screen.
 */
export interface PresenterView {
  module: string;
  order: number;
  fallback?: boolean;
  /** Render <JoinSplash /> (components/JoinSplash) when there is nothing to show yet. */
  Component: ComponentType<{ session: AudienceSession; itemId: string | null }>;
}
