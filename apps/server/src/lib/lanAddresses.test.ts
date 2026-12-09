import { describe, expect, it } from 'vitest';
import { isLocalRequest, lanAddresses } from './lanAddresses';

describe('isLocalRequest', () => {
  it('accepts a browser on this computer using localhost', () => {
    expect(isLocalRequest('127.0.0.1', 'localhost')).toBe(true);
    expect(isLocalRequest('::1', 'localhost:3000')).toBe(true);
    expect(isLocalRequest('::ffff:127.0.0.1', '127.0.0.1')).toBe(true);
  });

  it('refuses other devices and tunnelled requests', () => {
    expect(isLocalRequest('192.168.1.30', 'localhost')).toBe(false);
    expect(isLocalRequest('127.0.0.1', 'abc.trycloudflare.com')).toBe(false);
    expect(isLocalRequest('127.0.0.1', '192.168.1.20:3000')).toBe(false);
  });
});

describe('lanAddresses', () => {
  it('gives nothing inside a container', () => {
    expect(lanAddresses(true)).toEqual([]);
  });

  it('only lists private IPv4 addresses', () => {
    for (const ip of lanAddresses(false))
      expect(ip).toMatch(/^(192\.168\.|10\.|172\.(1[6-9]|2\d|3[01])\.)/);
  });
});
