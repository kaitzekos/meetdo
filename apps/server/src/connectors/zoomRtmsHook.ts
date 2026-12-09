import type { FastifyInstance } from 'fastify';
import type { AppContext } from '../context';
import { HttpError } from '../http/auth';
import { ingestMessages } from '../ingest/service';
import { getConnector, readConfig, setStatus } from './service';
import {
  parseRtmsStarted,
  parseRtmsStopped,
  startRtmsStream,
  type RtmsStreamOptions,
  type ZoomRtmsConfig,
} from './zoomRtms';
import { urlValidationResponse, verifyZoomSignature } from './zoomWebhook';

/** Live RTMS streams by connector id, then stream id. Lost on restart: Zoom does not resend rtms_started. */
const streams = new Map<string, Map<string, { stop(reason?: string): void }>>();

export function stopRtmsStreams(connectorId: string) {
  for (const s of streams.get(connectorId)?.values() ?? []) s.stop('Connector stopped');
  streams.delete(connectorId);
}

/** POST /hooks/zoom-rtms/:cid: Zoom app webhook that starts and stops RTMS chat streams for one connector. */
export function registerZoomRtmsHook(
  app: FastifyInstance,
  ctx: AppContext,
  connect?: RtmsStreamOptions['connect'],
) {
  app.register(async (scope) => {
    scope.addContentTypeParser('application/json', { parseAs: 'string' }, (_req, body, done) => {
      try {
        done(null, { raw: body as string, json: JSON.parse(body as string) });
      } catch (err) {
        done(err as Error, undefined);
      }
    });
    scope.post<{ Params: { cid: string }; Body: { raw: string; json: Record<string, unknown> } }>(
      '/hooks/zoom-rtms/:cid',
      async (req, reply) => {
        const row = getConnector(ctx, req.params.cid);
        if (!row || row.kind !== 'zoom-rtms' || !row.enabled)
          throw new HttpError(404, 'Unknown webhook');
        const cfg = readConfig<Partial<ZoomRtmsConfig>>(ctx, row);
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
          setStatus(
            ctx,
            row.id,
            'error',
            'Rejected a request with a bad signature. Check the secret token.',
          );
          return reply.code(401).send({ error: 'Bad signature' });
        }
        if (json.event === 'endpoint.url_validation') {
          const plainToken = String(
            (json.payload as { plainToken?: string } | undefined)?.plainToken ?? '',
          );
          setStatus(
            ctx,
            row.id,
            'connected',
            'Zoom validated this endpoint. Waiting for RTMS to start.',
          );
          return urlValidationResponse(cfg.secretToken, plainToken);
        }

        const stoppedId = parseRtmsStopped(json);
        if (stoppedId) {
          streams.get(row.id)?.get(stoppedId)?.stop('Zoom stopped RTMS');
          return { ok: true };
        }

        const start = parseRtmsStarted(json);
        if (!start) return { ok: true };
        if (!cfg.clientId || !cfg.clientSecret) {
          setStatus(
            ctx,
            row.id,
            'error',
            'RTMS started but the connector has no client ID or client secret.',
          );
          return { ok: true };
        }
        const mine = streams.get(row.id) ?? new Map<string, { stop(reason?: string): void }>();
        streams.set(row.id, mine);
        if (mine.has(start.streamId)) return { ok: true }; // Zoom retried the webhook.

        const cid = row.id;
        let ended = false;
        const handle = startRtmsStream({
          clientId: cfg.clientId,
          clientSecret: cfg.clientSecret,
          start,
          connect,
          onMessage(msg) {
            const current = getConnector(ctx, cid);
            if (!current?.enabled) return handle.stop('Connector disabled');
            ingestMessages(ctx, current.eventId, [msg]);
            setStatus(ctx, cid, 'receiving', null, true);
          },
          onStatus(status, detail) {
            setStatus(ctx, cid, status === 'reconnecting' ? 'connected' : status, detail);
          },
          onEnd(reason) {
            ended = true;
            mine.delete(start.streamId);
            if (!mine.size) streams.delete(cid);
            const current = getConnector(ctx, cid);
            if (current && current.status !== 'error')
              setStatus(ctx, cid, 'idle', `RTMS ended: ${reason}`);
          },
        });
        if (!ended) {
          mine.set(start.streamId, handle);
          setStatus(ctx, cid, 'connected', 'RTMS started, connecting to Zoom');
        }
        return { ok: true };
      },
    );
  });
}
