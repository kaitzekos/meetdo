const DEVICE_GAP_MS = 2_000;
const WINDOW_MS = 60_000;
/** High on purpose: a whole venue can share one Wi-Fi address. This only stops a single machine flooding. */
const PER_IP_PER_MINUTE = 600;

/**
 * Throttle for audience-page nominations. Lives outside the socket so reconnecting does not reset it.
 * Old entries are swept by age rather than dropped wholesale.
 */
export class AudienceThrottle {
  private lastByDevice = new Map<string, number>();
  private recentByIp = new Map<string, number[]>();
  private lastSweep = 0;

  constructor(
    private readonly deviceGapMs = DEVICE_GAP_MS,
    private readonly perIpPerMinute = PER_IP_PER_MINUTE,
  ) {}

  allow(eventId: string, deviceId: string, ip: string, now: number): boolean {
    this.sweep(now);
    const deviceKey = `${eventId}:${deviceId}`;
    if (now - (this.lastByDevice.get(deviceKey) ?? -Infinity) < this.deviceGapMs) return false;
    const ipKey = `${eventId}:${ip}`;
    const recent = (this.recentByIp.get(ipKey) ?? []).filter((t) => now - t < WINDOW_MS);
    if (recent.length >= this.perIpPerMinute) return false;
    recent.push(now);
    this.recentByIp.set(ipKey, recent);
    this.lastByDevice.set(deviceKey, now);
    return true;
  }

  private sweep(now: number) {
    if (now - this.lastSweep < WINDOW_MS) return;
    this.lastSweep = now;
    for (const [k, t] of this.lastByDevice) if (now - t >= this.deviceGapMs) this.lastByDevice.delete(k);
    for (const [k, list] of this.recentByIp) {
      const kept = list.filter((t) => now - t < WINDOW_MS);
      if (kept.length) this.recentByIp.set(k, kept);
      else this.recentByIp.delete(k);
    }
  }

  get size() {
    return this.lastByDevice.size + this.recentByIp.size;
  }
}
