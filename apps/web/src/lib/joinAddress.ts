import { joinAddress, type JoinAddress } from '@meetdo/shared';
import { useEffect, useState } from 'react';
import { api } from './api';

export interface ShareState {
  status: 'off' | 'starting' | 'on' | 'error';
  url: string | null;
  error: string | null;
}

interface ServerAddresses {
  publicUrl: string | null;
  lanAddresses?: string[];
  /** null when this server cannot share (it has a PUBLIC_URL, or PUBLIC_SHARE=off). */
  share?: ShareState | null;
}

/** How often open pages check for a new address, so a presenter already on screen follows "Share publicly". */
const REFRESH_MS = 15_000;

let latest: ServerAddresses | null = null;
let inflight: Promise<void> | null = null;
let timer: ReturnType<typeof setInterval> | null = null;
const listeners = new Set<() => void>();

/** Asks the server for its addresses again and tells every page part that shows them. */
export function refreshServerAddresses(): Promise<void> {
  inflight ??= api<ServerAddresses>('/api/server')
    .then((s) => {
      latest = s;
    })
    .catch(() => {})
    .finally(() => {
      inflight = null;
      for (const l of listeners) l();
    });
  return inflight;
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  timer ??= setInterval(() => {
    if (document.visibilityState === 'visible') void refreshServerAddresses();
  }, REFRESH_MS);
  if (latest) listener();
  else void refreshServerAddresses();
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0 && timer) {
      clearInterval(timer);
      timer = null;
    }
  };
}

function current(): JoinAddress & { ready: boolean; share: ShareState | null } {
  const address = joinAddress(window.location.origin, latest?.publicUrl, latest?.lanAddresses);
  return { ...address, ready: latest !== null, share: latest?.share ?? null };
}

/**
 * The address to print on join links and QR codes: PUBLIC_URL or the "Share publicly" address when there is one,
 * otherwise this page's address, with localhost swapped for the Wi-Fi address that phones can open.
 */
export function useJoinAddress() {
  const [address, setAddress] = useState(current);
  useEffect(() => subscribe(() => setAddress(current())), []);
  return address;
}
