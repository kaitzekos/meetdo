import type { Role } from './types';

export interface SavedEvent {
  id: string;
  code: string;
  title: string;
  role: Role;
  token: string;
  /** Kept when this browser created the event, so the admin can share the operator link. */
  operatorToken?: string;
  /** When the event was created, if this device knows it. */
  createdAt?: number;
  savedAt: number;
}

const KEY = 'meetdo:events';

export function savedEvents(): SavedEvent[] {
  try {
    const list = JSON.parse(localStorage.getItem(KEY) ?? '[]') as SavedEvent[];
    return Array.isArray(list) ? list.sort((a, b) => b.savedAt - a.savedAt) : [];
  } catch {
    return [];
  }
}

export function saveEvent(e: Omit<SavedEvent, 'savedAt'>): void {
  const others = savedEvents().filter((x) => x.id !== e.id);
  const prev = savedEvents().find((x) => x.id === e.id);
  // Never downgrade an admin entry to operator on this device.
  const next = prev?.role === 'admin' && e.role === 'operator' ? { ...prev } : { ...prev, ...e };
  localStorage.setItem(KEY, JSON.stringify([{ ...next, savedAt: Date.now() }, ...others].slice(0, 50)));
}

export function forgetEvent(id: string): void {
  localStorage.setItem(KEY, JSON.stringify(savedEvents().filter((x) => x.id !== id)));
}

export function savedEvent(id: string): SavedEvent | undefined {
  return savedEvents().find((x) => x.id === id);
}
