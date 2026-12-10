import type { ActiveItem } from '@meetdo/shared';
import type { StaffSession } from '../modules/types';
import { api } from './api';

/** True when this item is what the presenter screen shows right now. */
export const isOnPresenter = (session: StaffSession, module: string, id: string) =>
  session.hello.activeItem?.module === module && session.hello.activeItem.id === id;

/** Put an item on the presenter screen, or clear it with null. Skips the call when it is already there. */
export async function showOnPresenter(session: StaffSession, item: ActiveItem): Promise<void> {
  if (item && isOnPresenter(session, item.module, item.id)) return;
  await api(`/api/events/${session.eventId}/active`, {
    method: 'PUT',
    body: item,
    token: session.token,
  });
}
