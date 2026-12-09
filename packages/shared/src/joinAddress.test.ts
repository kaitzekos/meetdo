import { describe, expect, it } from 'vitest';
import { joinAddress } from './joinAddress';

describe('joinAddress', () => {
  it('uses PUBLIC_URL when it is set', () => {
    expect(
      joinAddress('http://localhost:3000', 'https://meetdo.example.org/', ['192.168.1.20']),
    ).toEqual({
      origin: 'https://meetdo.example.org',
      reach: 'public',
    });
  });

  it('swaps localhost for the network address so phones on the same Wi-Fi can join', () => {
    expect(joinAddress('http://localhost:3000', null, ['192.168.1.20'])).toEqual({
      origin: 'http://192.168.1.20:3000',
      reach: 'network',
    });
    expect(joinAddress('http://127.0.0.1:8080', null, ['10.0.0.5'])).toEqual({
      origin: 'http://10.0.0.5:8080',
      reach: 'network',
    });
    expect(joinAddress('http://[::1]', null, ['10.0.0.5'])).toEqual({
      origin: 'http://10.0.0.5',
      reach: 'network',
    });
  });

  it('says when only this computer can open the address', () => {
    expect(joinAddress('http://localhost:3000', null, [])).toEqual({
      origin: 'http://localhost:3000',
      reach: 'this-computer',
    });
  });

  it('keeps an address that others can already open', () => {
    expect(joinAddress('http://192.168.1.20:3000', null, ['192.168.1.20'])).toEqual({
      origin: 'http://192.168.1.20:3000',
      reach: 'network',
    });
    expect(joinAddress('https://abc.trycloudflare.com', null, ['192.168.1.20'])).toEqual({
      origin: 'https://abc.trycloudflare.com',
      reach: 'public',
    });
  });

  it('ignores a broken PUBLIC_URL', () => {
    expect(joinAddress('https://meetdo.example.org', 'not a url')).toEqual({
      origin: 'https://meetdo.example.org',
      reach: 'public',
    });
  });
});
