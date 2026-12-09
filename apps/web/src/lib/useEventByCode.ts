import type { EventPublic } from '@meetdo/shared';
import { useEffect, useState } from 'react';
import { ApiError, api } from './api';

/** Resolve a 6-digit code to an event id, with a clear message when it does not exist. */
export function useEventByCode(code: string | undefined) {
  const [event, setEvent] = useState<EventPublic | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notFound, setNotFound] = useState(false);
  useEffect(() => {
    if (!code) return;
    api<{ event: EventPublic }>(`/api/events/by-code/${code}`)
      .then((r) => setEvent(r.event))
      .catch((e: Error) => {
        setNotFound(e instanceof ApiError && e.status === 404);
        setError(e.message);
      });
  }, [code]);
  return { event, error, errorTitle: notFound ? 'Event not found' : 'Can’t open this event' };
}
