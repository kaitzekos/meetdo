import type { FastifyReply, FastifyRequest } from 'fastify';
import type { AppContext } from '../../context';
import { getConnector, setStatus, updateConnector } from '../../connectors/service';
import {
  abortableSleep,
  checkFacebook,
  runFacebookLive,
  type FacebookLiveConfig,
} from '../../connectors/facebookLive';
import {
  checkTeams,
  TeamsSession,
  teamsConfigProblem,
  type TeamsGraphConfig,
  type TeamsNotification,
} from '../../connectors/teamsGraph';
import { HttpError } from '../../http/auth';
import { ingestMessages } from '../../ingest/service';
import { registerPullDriver, type PullConnectorDriver } from '../connectors';
import type { MeetdoModule } from '../types';

/** Running Teams sessions by connector id, so the webhook routes can hand notifications to them. */
export const teamsSessions = new Map<string, TeamsSession>();

const receive =
  (ctx: AppContext, connectorId: string, eventId: string) =>
  (messages: Parameters<typeof ingestMessages>[2]) => {
    ingestMessages(ctx, eventId, messages);
    setStatus(ctx, connectorId, 'receiving', null, true);
  };

export const teamsDriver: PullConnectorDriver = {
  kind: 'teams-graph',
  check: (ctx, config) =>
    checkTeams(config as Partial<TeamsGraphConfig>, ctx.config.publicUrl, (input, init) =>
      fetch(input, init),
    ),
  start(ctx, connectorId, eventId, config) {
    const cfg = config as unknown as TeamsGraphConfig;
    const problem = teamsConfigProblem(cfg, ctx.config.publicUrl);
    if (problem) {
      setStatus(ctx, connectorId, 'error', problem);
      return { stop() {} };
    }
    const session = new TeamsSession(cfg, `${ctx.config.publicUrl}/hooks/teams/${connectorId}`, {
      fetch: (input, init) => fetch(input, init),
      now: ctx.now,
      save: (patch) => {
        try {
          updateConnector(ctx, connectorId, { config: patch });
        } catch {
          // Connector was deleted meanwhile.
        }
      },
      status: (status, detail) => setStatus(ctx, connectorId, status, detail),
      ingest: receive(ctx, connectorId, eventId),
    });
    teamsSessions.set(connectorId, session);
    setStatus(ctx, connectorId, 'connected', 'Creating the Microsoft Graph subscription…');
    void session.start();
    return {
      stop() {
        session.stop();
        if (teamsSessions.get(connectorId) === session) teamsSessions.delete(connectorId);
      },
    };
  },
};

export const facebookDriver: PullConnectorDriver = {
  kind: 'facebook',
  check: (_ctx, config) =>
    checkFacebook(config as Partial<FacebookLiveConfig>, (input, init) => fetch(input, init)),
  start(ctx, connectorId, eventId, config) {
    const cfg = config as unknown as FacebookLiveConfig;
    if (!cfg.pageAccessToken?.trim() || !cfg.liveVideoId?.trim()) {
      setStatus(ctx, connectorId, 'error', 'Fill in the Page access token and the live video id.');
      return { stop() {} };
    }
    const abort = new AbortController();
    setStatus(ctx, connectorId, 'connected', 'Connecting to Facebook Live comments…');
    void runFacebookLive(
      cfg,
      {
        fetch: (input, init) => fetch(input, init),
        sleep: abortableSleep,
        random: Math.random,
        now: ctx.now,
        status: (status, detail) => {
          if (!abort.signal.aborted) setStatus(ctx, connectorId, status, detail);
        },
        ingest: receive(ctx, connectorId, eventId),
      },
      abort.signal,
    ).catch(() => {
      if (!abort.signal.aborted)
        setStatus(
          ctx,
          connectorId,
          'error',
          'The Facebook connector stopped unexpectedly. Disable and enable it to retry.',
        );
    });
    return { stop: () => abort.abort() };
  },
};

type HookRoute = {
  Params: { cid: string };
  Querystring: { validationToken?: string };
  Body: unknown;
};

/** Microsoft Teams (Graph change notifications) and Facebook Live comment connectors. */
export const enterpriseConnectorsModule: MeetdoModule = {
  name: 'enterpriseConnectors',
  start() {
    // Runs before connectorsModule.start, which resumes enabled connectors with these drivers.
    registerPullDriver(teamsDriver);
    registerPullDriver(facebookDriver);
  },
  routes(app, ctx) {
    app.register(async (scope) => {
      // Graph's validation POST may have an empty body.
      scope.addContentTypeParser('application/json', { parseAs: 'string' }, (_req, body, done) => {
        if (!body) return done(null, {});
        try {
          done(null, JSON.parse(body as string));
        } catch (err) {
          done(err as Error, undefined);
        }
      });
      const hook =
        (lifecycle: boolean) => async (req: FastifyRequest<HookRoute>, reply: FastifyReply) => {
          const row = getConnector(ctx, req.params.cid);
          if (!row || row.kind !== 'teams-graph' || !row.enabled)
            throw new HttpError(404, 'Unknown webhook');
          // Subscription handshake: echo the decoded token as text/plain within 10 seconds.
          const token = req.query.validationToken;
          if (typeof token === 'string')
            return reply
              .code(200)
              .type('text/plain; charset=utf-8')
              .header('x-content-type-options', 'nosniff')
              .send(token);
          const value = (req.body as { value?: unknown } | null)?.value;
          const items = Array.isArray(value) ? (value as TeamsNotification[]) : [];
          const session = teamsSessions.get(row.id);
          // Answer fast; clientState is checked and messages are fetched after the reply.
          if (session && items.length)
            void (
              lifecycle ? session.handleLifecycle(items) : session.handleNotifications(items)
            ).catch(() => {});
          return reply.code(202).send();
        };
      scope.post<HookRoute>('/hooks/teams/:cid', hook(false));
      scope.post<HookRoute>('/hooks/teams/:cid/lifecycle', hook(true));
    });
  },
};
