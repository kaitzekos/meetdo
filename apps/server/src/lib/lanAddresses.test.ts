import { describe, expect, it } from 'vitest';
import { isLocalRequest, isSameComputer, lanAddresses } from './lanAddresses';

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

describe('isSameComputer', () => {
  it('accepts the browser on this computer, also through the Docker bridge', () => {
    expect(isSameComputer('127.0.0.1', 'localhost:3000', false)).toBe(true);
    expect(isSameComputer('172.17.0.1', 'localhost:3000', true)).toBe(true);
  });

  it('refuses everyone else', () => {
    expect(isSameComputer('172.17.0.1', 'localhost:3000', false)).toBe(false);
    expect(isSameComputer('203.0.113.9', 'localhost', true)).toBe(false);
    expect(isSameComputer('172.17.0.1', '192.168.1.20:3000', true)).toBe(false);
    expect(isSameComputer('127.0.0.1', 'abc.trycloudflare.com', true)).toBe(false);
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
