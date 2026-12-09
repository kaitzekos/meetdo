/** True while calls stay under `max` per window; past that the caller should serve its last answer. */
export function burstGuard(max = 5, windowMs = 1000) {
  let times: number[] = [];
  return (now: number) => {
    times = times.filter((t) => now - t < windowMs);
    if (times.length >= max) return false;
    times.push(now);
    return true;
  };
}
