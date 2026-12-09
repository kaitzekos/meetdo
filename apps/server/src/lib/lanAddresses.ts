import { existsSync } from 'node:fs';
import { networkInterfaces } from 'node:os';

/** Virtual adapters whose addresses phones on the Wi-Fi cannot reach. */
const VIRTUAL =
  /docker|veth|br-|vethernet|wsl|hyper-v|virtualbox|vmware|vboxnet|utun|tailscale|zerotier/i;

function rank(ip: string): number {
  if (ip.startsWith('192.168.')) return 0;
  if (ip.startsWith('10.')) return 1;
  return 2;
}

/** True inside Docker or Podman. */
export function runningInContainer(): boolean {
  return existsSync('/.dockerenv') || existsSync('/run/.containerenv');
}

const LOOPBACK_IP = /^(127\.|::1$|::ffff:127\.)/;
const LOOPBACK_HOST = /^(localhost|127\.\d+\.\d+\.\d+|\[::1\])(:\d+)?$/i;

/** True when the request comes from this computer and the browser is on a localhost address. */
export function isLocalRequest(ip: string, hostname: string): boolean {
  return LOOPBACK_IP.test(ip) && LOOPBACK_HOST.test(hostname);
}

const PRIVATE_IP = /^(::ffff:)?(10\.|172\.(1[6-9]|2\d|3[01])\.|192\.168\.)/;

/**
 * True when the request comes from the computer meetdo runs on, with the browser on localhost. In a container that
 * browser arrives through Docker's private bridge network instead of 127.0.0.1. Tunnelled visitors never pass: their
 * Host is the public address.
 */
export function isSameComputer(
  ip: string,
  hostname: string,
  inContainer = runningInContainer(),
): boolean {
  if (isLocalRequest(ip, hostname)) return true;
  return inContainer && PRIVATE_IP.test(ip) && LOOPBACK_HOST.test(hostname);
}

/**
 * This computer's addresses on the local network (Wi-Fi or cable), best first, so a host who opens meetdo on
 * localhost still gets a join link that phones can open. Empty inside a container: the address there is the
 * container's own, which phones cannot reach.
 */
export function lanAddresses(inContainer = runningInContainer()): string[] {
  if (inContainer) return [];
  const found: string[] = [];
  for (const [name, addrs] of Object.entries(networkInterfaces())) {
    if (VIRTUAL.test(name)) continue;
    for (const a of addrs ?? []) {
      if (a.family !== 'IPv4' || a.internal) continue;
      if (/^(192\.168\.|10\.|172\.(1[6-9]|2\d|3[01])\.)/.test(a.address)) found.push(a.address);
    }
  }
  return found.sort((x, y) => rank(x) - rank(y));
}
