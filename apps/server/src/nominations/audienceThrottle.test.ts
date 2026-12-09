import { describe, expect, it } from 'vitest';
import { AudienceThrottle } from './audienceThrottle';

describe('audience throttle', () => {
  it('allows one nomination per device every two seconds', () => {
    const t = new AudienceThrottle();
    expect(t.allow('e', 'd1', '1.1.1.1', 0)).toBe(true);
    expect(t.allow('e', 'd1', '1.1.1.1', 1_000)).toBe(false);
    expect(t.allow('e', 'd2', '1.1.1.1', 1_000)).toBe(true);
    expect(t.allow('e', 'd1', '1.1.1.1', 2_500)).toBe(true);
  });

  it('caps one address per minute without touching other addresses', () => {
    const t = new AudienceThrottle();
    for (let i = 0; i < 600; i++) expect(t.allow('e', `d${i}`, '9.9.9.9', i)).toBe(true);
    expect(t.allow('e', 'dx', '9.9.9.9', 700)).toBe(false);
    expect(t.allow('e', 'dy', '8.8.8.8', 700)).toBe(true);
    expect(t.allow('e', 'dz', '9.9.9.9', 61_000)).toBe(true);
  });

  it('sweeps stale entries by age', () => {
    const t = new AudienceThrottle();
    t.allow('e', 'd1', '1.1.1.1', 0);
    t.allow('e', 'd2', '2.2.2.2', 0);
    t.allow('e', 'd3', '3.3.3.3', 120_000);
    expect(t.size).toBe(2);
  });
});
