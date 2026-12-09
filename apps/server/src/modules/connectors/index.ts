import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { ingestBatchSchema, connectorKinds } from '@meetdo/shared';
import { connectors } from '../../db/schema';
import type { AppContext } from '../../context';
import {
  checkQuietConnectors,
  connectorForToken,
  createConnector,
  deleteConnector,
  getConnector,
  listConnectors,
  readConfig,
  setStatus,
  updateConnector,
} from '../../connectors/service';
import { parseChatLog } from '../../connectors/import';
import { mapZoomChatEvent, urlValidationResponse, verifyZoomSignature, type ZoomWebhookConfig } from '../../connectors/zoomWebhook';
import { registerZoomRtmsHook, stopRtmsStreams } from '../../connectors/zoomRtmsHook';
import { getEvent, roleFor } from '../../events/service';
import { bearer, HttpError, requireStaff } from '../../http/auth';
import { ingestMessages } from '../../ingest/service';
import type { MeetdoModule } from '../types';

/** Other modules (YouTube, Twitch, ...) register pull connectors here: start() runs while enabled. */
export interface PullConnectorDriver {
  kind: string;
  start(ctx: AppContext, connectorId: string, eventId: string, config: Record<string, unknown>): { stop(): void };
}
const drivers = new Map<string, PullConnectorDriver>();
const running = new Map<string, { stop(): void }>();
export const registerPullDriver = (d: PullConnectorDriver) => drivers.set(d.kind, d);

function syncDriver(ctx: AppContext, connectorId: string) {
  running.get(connectorId)?.stop();
  running.delete(connectorId);
  const row = getConnector(ctx, connectorId);
  if (!row || !row.enabled) return;
  const driver = drivers.get(row.kind);
  if (!driver) return;
  try {
    running.set(connectorId, driver.start(ctx, row.id, row.eventId, readConfig(ctx, row)));
  } catch (err) {
    setStatus(ctx, row.id, 'error', err instanceof Error ? err.message : 'Failed to start');
  }
}

const createBody = z.object({
  kind: z.enum(connectorKinds),
  label: z.string().max(120).default(''),
  config: z.record(z.string(), z.unknown()).default({}),
});

export const connectorsModule: MeetdoModule = {
  name: 'connectors',
  start(ctx) {
    setInterval(() => checkQuietConnectors(ctx), 5_000).unref();
    // Resume pull connectors after a restart.
    const rows = ctx.db.select().from(connectors).where(eq(connectors.enabled, true)).all();
    for (const r of rows) syncDriver(ctx, r.id);
  },
  snapshot(ctx, session) {
    return session.role ? { connectors: listConnectors(ctx, session.eventId) } : undefined;
  },
  routes(app, ctx) {
    app.get<{ Params: { id: string } }>('/api/events/:id/connectors', async (req) => {
      requireStaff(ctx, req, req.params.id);
      return listConnectors(ctx, req.params.id);
    });
    app.post<{ Params: { id: string } }>('/api/events/:id/connectors', async (req) => {
      requireStaff(ctx, req, req.params.id);
      const b = createBody.parse(req.body);
      const created = createConnector(ctx, req.params.id, b.kind, b.label, b.config);
      syncDriver(ctx, created.connector.id);
      return created;
    });
    app.patch<{ Params: { cid: string } }>('/api/connectors/:cid', async (req) => {
      const row = getConnector(ctx, req.params.cid);
      if (!row) throw new HttpError(404, 'Connector not found');
      requireStaff(ctx, req, row.eventId);
      const b = z
        .object({ label: z.string().max(120).optional(), enabled: z.boolean().optional(), config: z.record(z.string(), z.unknown()).optional() })
        .parse(req.body);
      updateConnector(ctx, row.id, b);
      if (b.enabled === false) stopRtmsStreams(row.id);
      syncDriver(ctx, row.id);
      return { ok: true };
    });
    app.delete<{ Params: { cid: string } }>('/api/connectors/:cid', async (req) => {
      const row = getConnector(ctx, req.params.cid);
      if (!row) return { ok: true };
      requireStaff(ctx, req, row.eventId);
      running.get(row.id)?.stop();
      running.delete(row.id);
      stopRtmsStreams(row.id);
      deleteConnector(ctx, row.id);
      return { ok: true };
    });

    /** Push ingest for the browser extension, bots and scripts. Auth: staff token or a connector's ingest token. */
    app.post<{ Params: { id: string } }>(
      '/api/events/:id/ingest',
      { config: { rateLimit: { max: 600, timeWindow: '1 minute' } }, bodyLimit: 2 * 1024 * 1024 },
      async (req) => {
        const event = getEvent(ctx, req.params.id);
        if (!event) throw new HttpError(404, 'Event not found');
        const token = bearer(req);
        const connector = connectorForToken(ctx, event.id, token);
        if (!connector && !roleFor(event, token)) throw new HttpError(401, 'Missing or invalid token');
        const { messages } = ingestBatchSchema.parse(req.body);
        const result = ingestMessages(ctx, event.id, messages);
        if (connector) setStatus(ctx, connector.id, 'receiving', null, true);
        return result;
      },
    );

    /** Paste or upload a saved chat log. */
    app.post<{ Params: { id: string } }>('/api/events/:id/import', { bodyLimit: 5 * 1024 * 1024 }, async (req) => {
      requireStaff(ctx, req, req.params.id);
      const b = z.object({ text: z.string().min(1).max(5_000_000), date: z.string().optional() }).parse(req.body);
      const base = b.date ? new Date(b.date) : new Date(ctx.now());
      const messages = parseChatLog(b.text, Number.isNaN(base.getTime()) ? new Date(ctx.now()) : base);
      if (!messages.length) return { accepted: 0, duplicates: 0, parsed: 0 };
      let accepted = 0;
      let duplicates = 0;
      for (let i = 0; i < messages.length; i += 1000) {
        const r = ingestMessages(ctx, req.params.id, messages.slice(i, i + 1000));
        accepted += r.accepted;
        duplicates += r.duplicates;
      }
      return { accepted, duplicates, parsed: messages.length };
    });

    registerZoomRtmsHook(app, ctx);

    /** Zoom webhook endpoint: one URL per connector, verified with that connector's secret token. */
    app.register(async (scope) => {
      scope.addContentTypeParser('application/json', { parseAs: 'string' }, (_req, body, done) => {
        try {
          done(null, { raw: body as string, json: JSON.parse(body as string) });
        } catch (err) {
          done(err as Error, undefined);
        }
      });
      scope.post<{ Params: { cid: string }; Body: { raw: string; json: Record<string, unknown> } }>(
        '/hooks/zoom/:cid',
        async (req, reply) => {
          const row = getConnector(ctx, req.params.cid);
          if (!row || row.kind !== 'zoom-webhook' || !row.enabled) throw new HttpError(404, 'Unknown webhook');
          const cfg = readConfig<ZoomWebhookConfig>(ctx, row);
          if (!cfg.secretToken) throw new HttpError(409, 'Connector has no secret token configured');
          const { raw, json } = req.body;
          const ok = verifyZoomSignature(
            cfg.secretToken,
            raw,
            req.headers['x-zm-request-timestamp'] as string | undefined,
            req.headers['x-zm-signature'] as string | undefined,
            ctx.now(),
          );
          if (!ok) {
            setStatus(ctx, row.id, 'error', 'Rejected a request with a bad signature. Check the secret token.');
            return reply.code(401).send({ error: 'Bad signature' });
          }
          if (json.event === 'endpoint.url_validation') {
            const plainToken = String((json.payload as { plainToken?: string } | undefined)?.plainToken ?? '');
            setStatus(ctx, row.id, 'connected', 'Zoom validated this endpoint');
            return urlValidationResponse(cfg.secretToken, plainToken);
          }
          const msg = mapZoomChatEvent(json);
          if (msg) {
            ingestMessages(ctx, row.eventId, [msg]);
            setStatus(ctx, row.id, 'receiving', null, true);
          }
          return { ok: true };
        },
      );
    });
  },
};
