/** Who can open an address: anyone online, people on the same network, or only this computer. */
export type AddressReach = 'public' | 'network' | 'this-computer';

export interface JoinAddress {
  /** The origin to put in join links and QR codes, such as https://meetdo.example.org or http://192.168.1.20:3000. */
  origin: string;
  reach: AddressReach;
}

function isLoopback(host: string): boolean {
  const h = host.replace(/^\[|\]$/g, '').toLowerCase();
  return (
    h === 'localhost' ||
    h.endsWith('.localhost') ||
    h === '::1' ||
    /^127\./.test(h) ||
    h === '0.0.0.0'
  );
}

function isPrivate(host: string): boolean {
  const h = host.replace(/^\[|\]$/g, '').toLowerCase();
  if (h.endsWith('.local') || h.endsWith('.internal') || h.endsWith('.lan')) return true;
  if (h.includes(':')) return /^f[cd]/.test(h) || h.startsWith('fe80');
  const ip = h.match(/^(\d{1,3})\.(\d{1,3})\.\d{1,3}\.\d{1,3}$/);
  if (!ip) return false;
  const a = Number(ip[1]);
  const b = Number(ip[2]);
  return (
    a === 10 ||
    (a === 192 && b === 168) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 169 && b === 254) ||
    (a === 100 && b >= 64 && b <= 127)
  );
}

function reachOf(host: string): AddressReach {
  if (isLoopback(host)) return 'this-computer';
  return isPrivate(host) ? 'network' : 'public';
}

/**
 * The address the audience should use to join. PUBLIC_URL wins when it is set. A page opened on localhost is swapped
 * for this computer's network address when the server knows one, so phones on the same Wi-Fi can still join.
 */
export function joinAddress(
  pageOrigin: string,
  publicUrl: string | null | undefined,
  lanAddresses: readonly string[] = [],
): JoinAddress {
  if (publicUrl) {
    try {
      const u = new URL(publicUrl);
      return { origin: u.origin, reach: reachOf(u.hostname) };
    } catch {
      // A broken PUBLIC_URL falls through to the page's own address.
    }
  }
  const page = new URL(pageOrigin);
  if (isLoopback(page.hostname) && lanAddresses.length > 0) {
    return {
      origin: `${page.protocol}//${lanAddresses[0]}${page.port ? `:${page.port}` : ''}`,
      reach: 'network',
    };
  }
  return { origin: page.origin, reach: reachOf(page.hostname) };
}
