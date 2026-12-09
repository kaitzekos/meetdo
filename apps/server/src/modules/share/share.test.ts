import { describe, expect, it } from 'vitest';
import { buildApp } from '../../app';
import { config } from '../../config';
import { openDb } from '../../db';
import { createEvent } from '../../events/service';

describe('share publicly', () => {
  it('lets only the event admin share, and reports the state in /api/server', async () => {
    const { app, ctx } = await buildApp({
      config: { ...config, publicUrl: null, shareEnabled: true },
      db: openDb(':memory:'),
      logger: false,
    });
    try {
      const event = createEvent(ctx, 'Town hall');
      const share = (token: string | null, action: string) =>
        app.inject({
          method: 'POST',
          url: `/api/events/${event.id}/share`,
          headers: token ? { authorization: `Bearer ${token}` } : {},
          payload: { action },
        });

      expect((await share(null, 'start')).statusCode).toBe(401);
      expect((await share(event.operatorToken, 'start')).statusCode).toBe(403);
      expect((await share(event.adminToken, 'launch')).statusCode).toBe(400);
      expect((await share(event.adminToken, 'stop')).json()).toEqual({
        status: 'off',
        url: null,
        error: null,
      });

      const server = (await app.inject({ method: 'GET', url: '/api/server' })).json();
      expect(server.publicUrl).toBeNull();
      expect(server.share).toEqual({ status: 'off', url: null, error: null });

      // Sharing is server-wide: an admin on another device, or a visitor through a tunnel, cannot touch it.
      const remote = await app.inject({
        method: 'POST',
        url: `/api/events/${event.id}/share`,
        headers: { authorization: `Bearer ${event.adminToken}`, host: '192.168.1.20:3000' },
        remoteAddress: '192.168.1.30',
        payload: { action: 'stop' },
      });
      expect(remote.statusCode).toBe(403);
      expect(remote.json().error).toMatch(/computer that meetdo runs on/);
      const tunnelled = await app.inject({
        method: 'POST',
        url: `/api/events/${event.id}/share`,
        headers: { authorization: `Bearer ${event.adminToken}`, host: 'abc.trycloudflare.com' },
        payload: { action: 'stop' },
      });
      expect(tunnelled.statusCode).toBe(403);
      const elsewhere = (
        await app.inject({
          method: 'GET',
          url: '/api/server',
          headers: { host: '192.168.1.20:3000' },
          remoteAddress: '192.168.1.30',
        })
      ).json();
      expect(elsewhere.share).toBeNull();
    } finally {
      await app.close();
    }
  });

  it('is unavailable when the server already has a PUBLIC_URL', async () => {
    const { app, ctx } = await buildApp({
      config: { ...config, publicUrl: 'https://meetdo.example.org', shareEnabled: false },
      db: openDb(':memory:'),
      logger: false,
    });
    try {
      const event = createEvent(ctx, 'Town hall');
      const res = await app.inject({
        method: 'POST',
        url: `/api/events/${event.id}/share`,
        headers: { authorization: `Bearer ${event.adminToken}` },
        payload: { action: 'start' },
      });
      expect(res.statusCode).toBe(409);
      expect(res.json().error).toMatch(/already has a public address/);
      const server = (await app.inject({ method: 'GET', url: '/api/server' })).json();
      expect(server).toMatchObject({
        publicUrl: 'https://meetdo.example.org',
        share: null,
        lanAddresses: [],
      });
    } finally {
      await app.close();
    }
  });
});
