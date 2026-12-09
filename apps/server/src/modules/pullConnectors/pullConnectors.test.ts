import { describe, expect, it } from 'vitest';
import { createConnector, getConnector, readConfig } from '../../connectors/service';
import type { Sink } from '../../connectors/pull/common';
import { defaultDeps } from '../../connectors/pull/common';
import { createEvent } from '../../events/service';
import { testContext } from '../../test/helpers';
import { wire } from '.';

describe('pull driver wiring', () => {
  it('ingests, reports status, stores rotated config, and goes silent after stop', () => {
    const t = testContext();
    const event = createEvent(t.ctx, 'Awards night');
    const { connector } = createConnector(t.ctx, event.id, 'restream', '', { accessToken: 'a', clientId: 'c' });
    let sink!: Sink;
    let stopped = false;
    const start = wire((_cfg: unknown, s: Sink) => {
      sink = s;
      return { stop: () => (stopped = true) };
    }, defaultDeps);
    const handle = start(t.ctx, connector.id, event.id, {});

    sink.status('connected', 'Connected to Restream chat.');
    expect(getConnector(t.ctx, connector.id)).toMatchObject({ status: 'connected', statusDetail: 'Connected to Restream chat.' });

    const msg = { connector: 'restream' as const, platformMessageId: 'twitch:1', senderId: 'twitch:9', senderName: 'Viewer', text: 'Hedy Lamarr', sentAt: 1 };
    sink.messages([msg]);
    expect(getConnector(t.ctx, connector.id)).toMatchObject({ status: 'receiving', lastMessageAt: t.at() });

    sink.saveConfig({ accessToken: 'b' });
    expect(readConfig(t.ctx, getConnector(t.ctx, connector.id)!)).toEqual({ accessToken: 'b', clientId: 'c' });

    handle.stop();
    expect(stopped).toBe(true);
    sink.status('error', 'late');
    expect(getConnector(t.ctx, connector.id)?.status).toBe('receiving');
  });
});
