import {
  botStateDone,
  botStatusSchema,
  meetingPlatformName,
  parseMeetingLink,
  type BotStatus,
} from '@meetdo/shared';
import { botCallbackBase } from '../../config';
import type { AppContext } from '../../context';
import {
  getConnector,
  issueIngestToken,
  setStatus,
  tokenMatches,
  updateConnector,
} from '../../connectors/service';
import { bearer, HttpError } from '../../http/auth';
import { registerPullDriver, syncDriver, type PullConnectorDriver } from '../connectors';
import type { MeetdoModule } from '../types';
import { flyRunner, offRunner, workerRunner, type BotRunner } from './runner';

export interface MeetingBotConfig {
  url?: string;
  botName?: string;
}

const DEFAULT_NAME = 'meetdo chat reader';

/** The connector status each bot step shows as. After `reading`, ingest moves it on to receiving and quiet. */
const statusFor: Record<BotStatus['state'], string> = {
  starting: 'starting',
  joining: 'joining',
  waiting: 'waiting',
  reading: 'connected',
  left: 'left',
  refused: 'error',
  failed: 'error',
};

export function runnerFrom(config: AppContext['config']): BotRunner {
  if (config.botRunner === 'worker') {
    if (!config.botWorkerUrl || !config.botWorkerSecret)
      return {
        ...offRunner,
        check: async () => ({
          ok: false,
          detail: 'BOT_RUNNER is worker, but BOT_WORKER_URL or BOT_WORKER_SECRET is missing.',
        }),
      };
    return workerRunner({ url: config.botWorkerUrl, secret: config.botWorkerSecret });
  }
  if (config.botRunner === 'fly') {
    const f = config.fly;
    if (!f.apiToken || !f.app)
      return {
        ...offRunner,
        check: async () => ({
          ok: false,
          detail: 'BOT_RUNNER is fly, but FLY_API_TOKEN or BOT_FLY_APP is missing.',
        }),
      };
    const env: Record<string, string> = {};
    if (f.zoomSdkKey && f.zoomSdkSecret) {
      env.ZOOM_SDK_KEY = f.zoomSdkKey;
      env.ZOOM_SDK_SECRET = f.zoomSdkSecret;
    }
    return flyRunner({ ...f, apiToken: f.apiToken, app: f.app, env });
  }
  return offRunner;
}

/** The meeting bot as a connector: turning the source on sends the bot, turning it off (or removing it) makes it leave. */
export function createMeetingBot(runner: BotRunner) {
  /** Sources with a bot out right now, for the MAX_BOTS cap. */
  const active = new Set<string>();

  const handle = (ctx: AppContext, id: string) => ({
    stop() {
      if (!active.delete(id)) return;
      runner.stop(id).catch((err) => console.warn(`[meeting-bot] stop ${id}: ${err.message}`));
    },
  });

  const driver: PullConnectorDriver = {
    kind: 'meeting-bot',
    start(ctx, id, eventId, config) {
      const cfg = config as MeetingBotConfig;
      const link = parseMeetingLink(cfg.url ?? '');
      if (!link) {
        setStatus(ctx, id, 'error', 'This is not a Google Meet, Teams or Zoom meeting link.');
        return { stop() {} };
      }
      const max = ctx.config.maxBots;
      if (!active.has(id) && active.size >= max) {
        setStatus(
          ctx,
          id,
          'error',
          `All ${max} bots are in meetings. Remove one, then send this one again.`,
        );
        return { stop() {} };
      }
      active.add(id);
      // A fresh token per run: a bot from an earlier run can no longer post or report.
      const token = issueIngestToken(ctx, id);
      const base = botCallbackBase(ctx.config);
      setStatus(ctx, id, 'starting', 'Sending the bot…');
      runner
        .launch({
          id,
          platform: link.platform,
          url: link.url,
          botName: cfg.botName?.trim() || DEFAULT_NAME,
          ingestUrl: `${base}/api/events/${eventId}/ingest`,
          statusUrl: `${base}/api/connectors/${id}/bot-status`,
          token,
          ...(link.meetingNumber && {
            meetingNumber: link.meetingNumber,
            passcode: link.passcode ?? '',
          }),
        })
        .catch((err: Error) => {
          active.delete(id);
          setStatus(ctx, id, 'error', err.message);
        });
      return handle(ctx, id);
    },
    // After a restart the bot is most likely still in the meeting with its token: keep it, don't send another.
    resume(ctx, id) {
      active.add(id);
      return handle(ctx, id);
    },
    async check(ctx, config) {
      const cfg = config as MeetingBotConfig;
      const link = parseMeetingLink(cfg.url ?? '');
      if (!link)
        return { ok: false, detail: 'Paste the meeting link from Google Meet, Teams or Zoom.' };
      const ready = await runner.check();
      if (!ready.ok) return ready;
      const zoomNote =
        link.platform === 'zoom'
          ? ' Zoom only lets the bot into meetings on the bot app’s own account.'
          : '';
      return {
        ok: true,
        detail: `${ready.detail} The bot will join ${meetingPlatformName[link.platform]} as “${cfg.botName?.trim() || DEFAULT_NAME}”.${zoomNote}`,
      };
    },
  };

  /** A step reported by the bot. When the bot is done the source turns itself off, so a restart never sends it back. */
  function report(ctx: AppContext, id: string, status: BotStatus) {
    if (botStateDone(status.state)) {
      active.delete(id);
      updateConnector(ctx, id, { enabled: false });
      syncDriver(ctx, id);
    }
    setStatus(ctx, id, statusFor[status.state], status.detail ?? null);
  }

  return { driver, report, active };
}

export function meetingBotModule(
  runner?: BotRunner,
): MeetdoModule & { bot?: ReturnType<typeof createMeetingBot> } {
  const mod: MeetdoModule & { bot?: ReturnType<typeof createMeetingBot> } = {
    name: 'meetingBot',
    start(ctx) {
      mod.bot ??= createMeetingBot(runner ?? runnerFrom(ctx.config));
      registerPullDriver(mod.bot.driver);
    },
    routes(app, ctx) {
      /** Steps from the bot, authenticated with its source's ingest token. */
      app.post<{ Params: { cid: string } }>(
        '/api/connectors/:cid/bot-status',
        { config: { rateLimit: { max: 120, timeWindow: '1 minute' } } },
        async (req) => {
          const row = getConnector(ctx, req.params.cid);
          if (!row || row.kind !== 'meeting-bot' || !tokenMatches(row, bearer(req)))
            throw new HttpError(401, 'Missing or invalid token');
          mod.bot ??= createMeetingBot(runner ?? runnerFrom(ctx.config));
          mod.bot.report(ctx, row.id, botStatusSchema.parse(req.body));
          return { ok: true };
        },
      );
    },
  };
  return mod;
}
