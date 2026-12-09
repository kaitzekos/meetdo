import { describe, expect, it } from 'vitest';
import { buildApp } from '../../app';
import { openDb } from '../../db';
import { createEvent } from '../../events/service';

describe('connector checks and required details', () => {
  it('refuses a source with missing details and tests zoom and push sources honestly', async () => {
    const { app, ctx } = await buildApp({ db: openDb(':memory:'), logger: false });
    try {
      const event = createEvent(ctx, 'Town hall');
      const headers = { authorization: `Bearer ${event.operatorToken}` };
      const post = (url: string, payload: unknown) =>
        app.inject({ method: 'POST', url, headers, payload: payload as object });

      const missing = await post(`/api/events/${event.id}/connectors`, {
        kind: 'discord',
        config: { botToken: 'x' },
      });
      expect(missing.statusCode).toBe(400);
      expect(missing.json().error).toMatch(/channelId/);

      const unauth = await app.inject({
        method: 'POST',
        url: `/api/events/${event.id}/connectors/check`,
        payload: { kind: 'extension' },
      });
      expect(unauth.statusCode).toBe(401);

      // Zoom can never reach a localhost dashboard; the check says so before anything is saved.
      const local = await post(`/api/events/${event.id}/connectors/check`, {
        kind: 'zoom-webhook',
        config: { secretToken: 's' },
        origin: 'http://localhost:5173',
      });
      expect(local.json()).toEqual({
        ok: false,
        detail: expect.stringMatching(/localhost only works on this computer/),
      });
      const tunnel = await post(`/api/events/${event.id}/connectors/check`, {
        kind: 'zoom-webhook',
        config: { secretToken: 's' },
        origin: 'https://abc.trycloudflare.com',
      });
      expect(tunnel.json().ok).toBeNull();
      const noSecret = await post(`/api/events/${event.id}/connectors/check`, {
        kind: 'zoom-rtms',
        config: {},
        origin: 'https://abc.trycloudflare.com',
      });
      expect(noSecret.json()).toEqual({ ok: false, detail: expect.stringMatching(/secret token/) });

      const created = await post(`/api/events/${event.id}/connectors`, {
        kind: 'extension',
        config: {},
      });
      expect(created.statusCode).toBe(200);
      const cid = created.json().connector.id as string;
      const waiting = await post(`/api/connectors/${cid}/check`, {});
      expect(waiting.json()).toEqual({
        ok: null,
        detail: expect.stringMatching(/Nothing received yet\. Open the meetdo extension/),
      });

      const ingest = await app.inject({
        method: 'POST',
        url: `/api/events/${event.id}/ingest`,
        headers: { authorization: `Bearer ${created.json().ingestToken}` },
        payload: {
          messages: [
            { connector: 'extension', senderName: 'Ann', text: 'hello', sentAt: Date.now() },
          ],
        },
      });
      expect(ingest.statusCode).toBe(200);
      expect((await post(`/api/connectors/${cid}/check`, {})).json()).toEqual({
        ok: true,
        detail: expect.stringMatching(/Receiving chat/),
      });
    } finally {
      await app.close();
    }
  }, 30_000);
});
