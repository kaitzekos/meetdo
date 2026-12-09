import { useEffect, useState } from 'react';
import { useKeyedState } from '../../lib/keyedState';
import { useSocketEvent } from '../../lib/socket';
import type { StaffSession } from '../../modules/types';

export interface ConnectorView {
  id: string;
  kind: string;
  label: string;
  enabled: boolean;
  status: 'idle' | 'connected' | 'receiving' | 'quiet' | 'error' | string;
  statusDetail: string | null;
  lastMessageAt: number | null;
  createdAt: number;
  publicConfig: Record<string, unknown>;
}

export function useConnectors(session: StaffSession) {
  const initial = (session.hello.modules.connectors as { connectors?: ConnectorView[] } | undefined)?.connectors ?? [];
  const [list, setList] = useKeyedState<ConnectorView[]>(initial, session.hello.modules);
  useSocketEvent<ConnectorView[]>(session.live.socket, 'connectors:changed', setList);
  useSocketEvent<ConnectorView>(session.live.socket, 'connectors:status', (c) =>
    setList((l) => l.map((x) => (x.id === c.id ? c : x))),
  );
  return list;
}

/** Re-render every few seconds so "12s ago" stays true. */
export function useNow(intervalMs = 5_000) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(t);
  }, [intervalMs]);
  return now;
}

export const statusText: Record<string, string> = {
  idle: 'Waiting for the first message',
  connected: 'Connected',
  receiving: 'Receiving',
  quiet: 'Quiet',
  error: 'Needs attention',
  starting: 'Sending the bot',
  joining: 'Joining',
  waiting: 'Waiting to be let in',
  left: 'Left the meeting',
};
