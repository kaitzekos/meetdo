import type { AppContext } from '../../context';
import {
  defaultDeps,
  errText,
  type Deps,
  type DriverHandle,
  type Sink,
} from '../../connectors/pull/common';
import { checkDiscord, runDiscord } from '../../connectors/pull/discord';
import { checkRestream, runRestream } from '../../connectors/pull/restream';
import { checkTwitch, runTwitch } from '../../connectors/pull/twitch';
import { checkYouTube, runYouTube } from '../../connectors/pull/youtube';
import { setStatus, updateConnector } from '../../connectors/service';
import { ingestMessages } from '../../ingest/service';
import { registerPullDriver } from '../connectors';
import type { MeetdoModule } from '../types';

/** Connects a driver to ingest and connector status, and mutes it once stopped so late callbacks are ignored. */
export function wire<C>(
  run: (cfg: C, sink: Sink, deps: Deps) => DriverHandle,
  deps: Deps = defaultDeps,
) {
  return (
    ctx: AppContext,
    connectorId: string,
    eventId: string,
    config: Record<string, unknown>,
  ): DriverHandle => {
    let live = true;
    const sink: Sink = {
      messages(batch) {
        if (!live || !batch.length) return;
        try {
          ingestMessages(ctx, eventId, batch);
          setStatus(ctx, connectorId, 'receiving', null, true);
        } catch (err) {
          setStatus(ctx, connectorId, 'error', `Could not store chat messages: ${errText(err)}`);
        }
      },
      status(status, detail) {
        if (live) setStatus(ctx, connectorId, status, detail);
      },
      saveConfig(patch) {
        if (live) updateConnector(ctx, connectorId, { config: patch });
      },
    };
    const handle = run(config as C, sink, deps);
    return {
      stop() {
        live = false;
        handle.stop();
      },
    };
  };
}

/** YouTube Live, Twitch, Discord and Restream chat. Runs before the connectors module so drivers exist when it resumes them. */
export const pullConnectorsModule: MeetdoModule = {
  name: 'pullConnectors',
  start() {
    registerPullDriver({
      kind: 'youtube',
      start: wire(runYouTube),
      check: (_ctx, cfg) => checkYouTube(cfg, defaultDeps),
    });
    registerPullDriver({
      kind: 'twitch',
      start: wire(runTwitch),
      check: (_ctx, cfg) => checkTwitch(cfg, defaultDeps),
    });
    registerPullDriver({
      kind: 'discord',
      start: wire(runDiscord),
      check: (_ctx, cfg) => checkDiscord(cfg, defaultDeps),
    });
    registerPullDriver({
      kind: 'restream',
      start: wire(runRestream),
      check: (_ctx, cfg) => checkRestream(cfg, defaultDeps),
    });
  },
};
