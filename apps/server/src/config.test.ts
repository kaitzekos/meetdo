import { describe, expect, it } from 'vitest';
import { botRunner, trustProxy } from './config';

describe('TRUST_PROXY', () => {
  it('defaults to not trusting forwarded headers', () => {
    expect(trustProxy(undefined)).toBe(false);
    expect(trustProxy('false')).toBe(false);
  });
  it('turns a number into a hop limit', () => {
    const fn = trustProxy('1') as (addr: string, hop: number) => boolean;
    expect(fn('10.0.0.1', 0)).toBe(true);
    expect(fn('10.0.0.1', 1)).toBe(false);
  });
  it('accepts IPs and CIDRs and rejects anything else', () => {
    expect(trustProxy('10.0.0.0/8, ::1')).toEqual(['10.0.0.0/8', '::1']);
    expect(() => trustProxy('loopback')).toThrow(/TRUST_PROXY/);
    expect(() => trustProxy('10.0.0.0/40')).toThrow(/TRUST_PROXY/);
  });
});

describe('BOT_RUNNER', () => {
  it('is off unless set to worker or fly', () => {
    expect(botRunner(undefined)).toBe('off');
    expect(botRunner(' worker ')).toBe('worker');
    expect(botRunner('fly')).toBe('fly');
    expect(() => botRunner('docker')).toThrow(/BOT_RUNNER/);
  });
});
