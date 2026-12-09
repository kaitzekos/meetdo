/**
 * Counts failed lookups per key (an IP) in a fixed window. Used for event codes: a whole room on one
 * venue Wi-Fi shares a public IP and must be able to join, while guessing codes should stay slow.
 */
export function missLimiter(limit: number, windowMs: number, maxKeys = 10_000) {
  const misses = new Map<string, { count: number; resetAt: number }>();
  return {
    blocked(key: string, now: number) {
      const m = misses.get(key);
      return Boolean(m && m.resetAt > now && m.count >= limit);
    },
    miss(key: string, now: number) {
      const m = misses.get(key);
      if (m && m.resetAt > now) {
        m.count += 1;
        return;
      }
      if (misses.size >= maxKeys) for (const [k, v] of misses) if (v.resetAt <= now) misses.delete(k);
      if (misses.size >= maxKeys) misses.delete(misses.keys().next().value!);
      misses.set(key, { count: 1, resetAt: now + windowMs });
    },
  };
}
