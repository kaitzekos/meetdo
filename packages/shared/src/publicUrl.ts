const TUNNEL_HINT =
  'Run a tunnel (cloudflared tunnel --url http://localhost:3000) or deploy meetdo, then use that https address.';

function isPrivateHost(host: string): boolean {
  const h = host.replace(/^\[|\]$/g, '').toLowerCase();
  if (
    h === 'localhost' ||
    h.endsWith('.localhost') ||
    h.endsWith('.local') ||
    h.endsWith('.internal')
  )
    return true;
  if (h.includes(':')) return h === '::1' || h === '::' || /^f[cd]/.test(h) || h.startsWith('fe80');
  const ip = h.match(/^(\d{1,3})\.(\d{1,3})\.\d{1,3}\.\d{1,3}$/);
  if (!ip) return false;
  const a = Number(ip[1]);
  const b = Number(ip[2]);
  return (
    a === 127 ||
    a === 10 ||
    a === 0 ||
    (a === 192 && b === 168) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 169 && b === 254) ||
    (a === 100 && b >= 64 && b <= 127)
  );
}

/**
 * Why Zoom or Microsoft could not deliver to this address, as a sentence for the operator; null when it looks reachable.
 * It cannot prove reachability, only rule out addresses that can never work.
 */
export function publicUrlProblem(url: string | null | undefined): string | null {
  if (!url)
    return `This server has no public address, so Zoom and Microsoft cannot send chat to it. ${TUNNEL_HINT}`;
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return `"${url}" is not a valid address.`;
  }
  if (isPrivateHost(u.hostname))
    return `${u.hostname} only works on this computer or network; Zoom and Microsoft cannot reach it. ${TUNNEL_HINT}`;
  if (u.protocol !== 'https:')
    return `Zoom and Microsoft only send to https addresses, and ${u.origin} is not https. ${TUNNEL_HINT}`;
  return null;
}
