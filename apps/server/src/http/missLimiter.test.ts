import { describe, expect, it } from 'vitest';
import { missLimiter } from './missLimiter';

describe('missLimiter', () => {
  it('blocks a key after the limit and lets it through again after the window', () => {
    const l = missLimiter(3, 1000);
    for (let i = 0; i < 3; i++) {
      expect(l.blocked('a', 0)).toBe(false);
      l.miss('a', 0);
    }
    expect(l.blocked('a', 10)).toBe(true);
    expect(l.blocked('b', 10)).toBe(false);
    expect(l.blocked('a', 1000)).toBe(false);
  });

  it('stays bounded in memory', () => {
    const l = missLimiter(1, 1000, 2);
    l.miss('a', 0);
    l.miss('b', 0);
    l.miss('c', 0);
    expect(l.blocked('a', 1)).toBe(false);
    expect(l.blocked('c', 1)).toBe(true);
  });
});
