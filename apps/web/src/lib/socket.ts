import { useEffect, useEffectEvent, useState } from 'react';
import { io, type Socket } from 'socket.io-client';
import { deviceId } from './device';
import type { Hello } from './types';

export type LinkStatus = 'connecting' | 'live' | 'reconnecting' | 'failed';

export interface LiveEvent {
  socket: Socket | null;
  status: LinkStatus;
  error: string | null;
  hello: Hello | null;
}

const errorText: Record<string, string> = {
  'event-not-found': 'This event no longer exists.',
  'bad-token': 'This staff link is not valid for the event. Ask the host for a fresh link.',
  'bad-handshake': 'Could not join the event.',
};

/**
 * One socket per screen. The server sends a full snapshot ("hello") on every connect,
 * so a reconnect or refresh always lands on the true state with nothing counted twice.
 * With `resyncOnSwitch`, a change of what is on screen also brings a fresh snapshot.
 */
export function useLiveEvent(
  eventId: string | null | undefined,
  token?: string | null,
  { resyncOnSwitch = false }: { resyncOnSwitch?: boolean } = {},
): LiveEvent {
  const [state, setState] = useState<LiveEvent>({ socket: null, status: 'connecting', error: null, hello: null });
  useEffect(() => {
    if (!eventId) return;
    const socket = io({
      auth: { eventId, deviceId: deviceId(), token: token ?? null },
      transports: ['websocket', 'polling'],
    });

    socket.on('hello', (hello: Hello | null) => {
      if (!hello) return setState((s) => ({ ...s, status: 'failed', error: errorText['event-not-found']! }));
      setState((s) => ({ ...s, hello, status: 'live', error: null }));
    });
    socket.on('connect', () => setState((s) => ({ ...s, socket, status: s.hello ? 'live' : 'connecting' })));
    socket.on('disconnect', (reason) => {
      setState((s) => ({ ...s, status: 'reconnecting' }));
      // The server drops staff connections when the operator link is replaced. Socket.IO does not retry
      // a server-side disconnect by itself; reconnect so the token is checked again (a revoked one fails).
      if (reason === 'io server disconnect') socket.connect();
    });
    socket.on('connect_error', (err) => {
      const fatal = err.message in errorText;
      setState((s) => ({ ...s, status: fatal ? 'failed' : 'reconnecting', error: errorText[err.message] ?? null }));
      if (fatal) socket.disconnect();
    });
    socket.on('event:settings', (settings: Hello['settings']) =>
      setState((s) => (s.hello ? { ...s, hello: { ...s.hello, settings } } : s)),
    );
    const applyActive = (activeItem: Hello['activeItem'], fresh?: Hello) =>
      setState((s) => {
        const base = fresh ?? s.hello;
        return base ? { ...s, hello: { ...base, activeItem } } : s;
      });
    let switches = 0;
    socket.on('event:active', (activeItem: Hello['activeItem']) => {
      if (!resyncOnSwitch) return applyActive(activeItem);
      // The presenter mounts only the view on screen, so the incoming one missed every update while hidden.
      // Switch together with a fresh snapshot so it never opens on stale data. The payload's item wins,
      // since the server may answer a burst with an older snapshot.
      const mine = ++switches;
      socket.timeout(5000).emit('resync', (err: Error | null, fresh?: Hello | null) => {
        if (mine === switches) applyActive(activeItem, !err && fresh ? fresh : undefined);
      });
    });
    return () => {
      socket.removeAllListeners();
      socket.disconnect();
    };
  }, [eventId, token, resyncOnSwitch]);

  return state;
}

/** Subscribe to one server event for the life of the component. */
export function useSocketEvent<T>(socket: Socket | null, name: string, handler: (payload: T) => void): void {
  const onEvent = useEffectEvent(handler);
  useEffect(() => {
    if (!socket) return;
    const fn = (payload: T) => onEvent(payload);
    socket.on(name, fn);
    return () => {
      socket.off(name, fn);
    };
  }, [socket, name]);
}
