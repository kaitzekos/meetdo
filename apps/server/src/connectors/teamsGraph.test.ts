import { constants, createCipheriv, createHmac, generateKeyPairSync, publicEncrypt, randomBytes } from 'node:crypto';
import Fastify from 'fastify';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { NormalizedChatMessage } from '@meetdo/shared';
import { createEvent } from '../events/service';
import { enterpriseConnectorsModule, teamsSessions } from '../modules/enterpriseConnectors';
import { testContext } from '../test/helpers';
import { createConnector } from './service';
import {
  RENEW_BEFORE_MS,
  SUBSCRIPTION_MINUTES,
  TeamsSession,
  decryptResourceData,
  mapTeamsMessage,
  stripHtml,
  teamsConfigProblem,
  type TeamsGraphConfig,
} from './teamsGraph';

const chatId = '19:meeting_abc123@thread.v2';
const baseCfg: TeamsGraphConfig = { tenantId: 't', clientId: 'c', clientSecret: 's3cret', chatId };
const hook = 'https://meetdo.example.com/hooks/teams/cid1';

/** Recorded Graph chatMessage (shape from the Graph docs). */
const sampleMessage = (id: string, content: string, createdDateTime = '2026-12-09T18:02:11.105Z') => ({
  id,
  replyToId: null,
  messageType: 'message',
  createdDateTime,
  deletedDateTime: null,
  chatId,
  from: { application: null, device: null, user: { id: 'aad-user-1', displayName: 'Robin Kline', userIdentityType: 'aadUser' } },
  body: { contentType: 'html', content },
  attachments: [],
  mentions: [],
});

interface Call {
  method: string;
  url: string;
  body: unknown;
}

/** Fake fetch for login.microsoftonline.com and graph.microsoft.com. */
function fakeGraph(handlers: Record<string, (call: Call) => Response | Promise<Response>> = {}) {
  const calls: Call[] = [];
  const fetch = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    const method = init?.method ?? 'GET';
    const body = typeof init?.body === 'string' ? JSON.parse(init.body) : init?.body;
    const call = { method, url, body };
    if (url.includes('login.microsoftonline.com')) return Response.json({ access_token: 'tok', expires_in: 3600 });
    calls.push(call);
    const key = Object.keys(handlers).find((k) => `${method} ${url}`.includes(k));
    if (key) return handlers[key]!(call);
    if (method === 'POST' && url.endsWith('/subscriptions'))
      return Response.json({ id: `sub-${calls.length}`, expirationDateTime: new Date(Date.now() + SUBSCRIPTION_MINUTES * 60_000).toISOString() }, { status: 201 });
    if (method === 'PATCH') return Response.json({ expirationDateTime: new Date(Date.now() + SUBSCRIPTION_MINUTES * 60_000).toISOString() });
    if (method === 'DELETE') return new Response(null, { status: 204 });
    return Response.json({ error: { message: 'not mocked' } }, { status: 500 });
  });
  return { fetch: fetch as unknown as typeof globalThis.fetch, calls };
}

function session(cfg: Partial<TeamsGraphConfig> = {}, handlers?: Parameters<typeof fakeGraph>[0]) {
  const g = fakeGraph(handlers);
  const ingested: NormalizedChatMessage[] = [];
  const statuses: [string, string][] = [];
  const saved: Partial<TeamsGraphConfig>[] = [];
  const s = new TeamsSession({ ...baseCfg, ...cfg }, hook, {
    fetch: g.fetch,
    now: () => Date.now(),
    save: (p) => saved.push(p),
    status: (st, d) => statuses.push([st, d]),
    ingest: (m) => ingested.push(...m),
  });
  return { s, ...g, ingested, statuses, saved };
}

afterEach(() => {
  vi.useRealTimers();
});

describe('teams html stripping', () => {
  it('keeps visible text, emoji alt text and mentions', () => {
    expect(stripHtml('<p>Hi&nbsp;<at id="0">Everyone</at></p>')).toBe('Hi Everyone');
    expect(stripHtml('<p>I am looking&nbsp;<emoji id="1f440_eyes" alt="👀" title="Eyes"></emoji></p>')).toBe('I am looking 👀');
    expect(stripHtml('<div><div>Byron&nbsp;Lazine</div><div>for &quot;best&quot; &amp; brightest &#8211; &#x1F44D;</div></div>')).toBe(
      'Byron Lazine for "best" & brightest – 👍',
    );
    expect(stripHtml('line one<br>line two')).toBe('line one line two');
    expect(stripHtml('<attachment id="1727881360458"></attachment>')).toBe('');
  });
});

describe('teams message mapping', () => {
  it('maps a user message', () => {
    expect(mapTeamsMessage(sampleMessage('1612289992105', '<p>Jane <b>Doe</b></p>'), 0)).toEqual({
      connector: 'teams-graph',
      platformMessageId: '1612289992105',
      senderId: 'aad-user-1',
      senderName: 'Robin Kline',
      text: 'Jane Doe',
      sentAt: Date.parse('2026-12-09T18:02:11.105Z'),
    });
  });

  it('skips system events, bots, deleted and empty messages', () => {
    expect(mapTeamsMessage({ ...sampleMessage('1', 'x'), messageType: 'systemEventMessage', from: null }, 0)).toBeNull();
    expect(mapTeamsMessage({ ...sampleMessage('1', 'x'), from: { application: { id: 'bot' }, user: null } }, 0)).toBeNull();
    expect(mapTeamsMessage({ ...sampleMessage('1', 'x'), deletedDateTime: '2026-12-09T18:03:00Z' }, 0)).toBeNull();
    expect(mapTeamsMessage(sampleMessage('1', '<attachment id="9"></attachment>'), 0)).toBeNull();
  });

  it('falls back when Graph returns no display name', () => {
    const m = sampleMessage('1', 'hello');
    m.from.user.displayName = null as unknown as string;
    expect(mapTeamsMessage(m, 0)?.senderName).toBe('Teams attendee');
  });
});

describe('teams config check', () => {
  it('needs an https PUBLIC_URL and the required fields', () => {
    expect(teamsConfigProblem(baseCfg, null)).toBe("Set PUBLIC_URL to this server's public https address");
    expect(teamsConfigProblem(baseCfg, 'http://insecure.example.com')).toBe("Set PUBLIC_URL to this server's public https address");
    expect(teamsConfigProblem({ ...baseCfg, clientSecret: '' }, 'https://x.example.com')).toMatch(/Fill in/);
    expect(teamsConfigProblem({ ...baseCfg, chatId: 'not-a-chat' }, 'https://x.example.com')).toMatch(/19:meeting_/);
    expect(teamsConfigProblem({ ...baseCfg, certificatePem: 'x' }, 'https://x.example.com')).toMatch(/both/);
    expect(teamsConfigProblem(baseCfg, 'https://x.example.com')).toBeNull();
  });
});

describe('teams rich notification decryption', () => {
  const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const privatePem = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();

  /** Encrypts like Microsoft Graph: random AES-256 key, IV = first 16 key bytes, HMAC over ciphertext, RSA-OAEP-SHA1 key wrap. */
  function encryptLikeGraph(resource: unknown) {
    const key = randomBytes(32);
    const cipher = createCipheriv('aes-256-cbc', key, key.subarray(0, 16));
    const data = Buffer.concat([cipher.update(JSON.stringify(resource), 'utf8'), cipher.final()]);
    return {
      data: data.toString('base64'),
      dataSignature: createHmac('sha256', key).update(data).digest('base64'),
      dataKey: publicEncrypt({ key: publicKey, padding: constants.RSA_PKCS1_OAEP_PADDING, oaepHash: 'sha1' }, key).toString('base64'),
      encryptionCertificateId: 'meetdo-test',
    };
  }

  it('round-trips a chat message', () => {
    const msg = sampleMessage('42', '<p>Nominate Byron</p>');
    expect(decryptResourceData(encryptLikeGraph(msg), privatePem)).toEqual(msg);
  });

  it('rejects a tampered payload', () => {
    const enc = encryptLikeGraph(sampleMessage('42', 'x'));
    const bytes = Buffer.from(enc.data, 'base64');
    bytes[0] = bytes[0]! ^ 1;
    expect(() => decryptResourceData({ ...enc, data: bytes.toString('base64') }, privatePem)).toThrow(/signature/);
  });

  it('ingests encrypted notifications without fetching the message', async () => {
    const t = session({ certificatePem: '-----BEGIN CERTIFICATE-----\nAAAA\n-----END CERTIFICATE-----', privateKeyPem: privatePem });
    await t.s.start();
    expect(t.calls[0]!.body).toMatchObject({ includeResourceData: true, encryptionCertificate: 'AAAA' });
    await t.s.handleNotifications([
      { clientState: t.s.clientState, changeType: 'created', resourceData: { id: '42' }, encryptedContent: encryptLikeGraph(sampleMessage('42', 'Byron')) },
    ]);
    expect(t.ingested.map((m) => m.text)).toEqual(['Byron']);
    expect(t.calls.filter((c) => c.method === 'GET')).toHaveLength(0);
    t.s.stop();
  });
});

describe('teams subscription session', () => {
  it('creates a subscription with both hook URLs and a secret clientState', async () => {
    const t = session({ subscriptionId: 'old-sub' });
    await t.s.start();
    expect(t.calls[0]).toMatchObject({ method: 'DELETE', url: 'https://graph.microsoft.com/v1.0/subscriptions/old-sub' });
    expect(t.calls[1]).toMatchObject({ method: 'POST', url: 'https://graph.microsoft.com/v1.0/subscriptions' });
    expect(t.calls[1]!.body).toMatchObject({
      changeType: 'created',
      resource: `/chats/${chatId}/messages`,
      notificationUrl: hook,
      lifecycleNotificationUrl: `${hook}/lifecycle`,
      clientState: t.s.clientState,
      includeResourceData: false,
    });
    expect(t.saved).toEqual([{ notificationSecret: t.s.clientState }, { subscriptionId: 'sub-2' }]);
    expect(t.statuses.at(-1)).toEqual(['connected', 'Subscribed to the meeting chat. Waiting for messages.']);
    t.s.stop();
    await vi.waitFor(() => expect(t.calls.at(-1)).toMatchObject({ method: 'DELETE', url: 'https://graph.microsoft.com/v1.0/subscriptions/sub-2' }));
  });

  it('checks clientState and fetches basic notifications by id once', async () => {
    const t = session({}, { [`GET https://graph.microsoft.com/v1.0/chats/`]: () => Response.json(sampleMessage('7', '<p>Jane Doe</p>')) });
    await t.s.start();
    const n = { changeType: 'created', resourceData: { id: '7' } };
    await t.s.handleNotifications([{ ...n, clientState: 'forged' }]);
    expect(t.ingested).toHaveLength(0);
    await t.s.handleNotifications([{ ...n, clientState: t.s.clientState }]);
    await t.s.handleNotifications([{ ...n, clientState: t.s.clientState }]);
    expect(t.ingested.map((m) => m.text)).toEqual(['Jane Doe']);
    const gets = t.calls.filter((c) => c.method === 'GET');
    expect(gets).toHaveLength(1);
    expect(gets[0]!.url).toBe(`https://graph.microsoft.com/v1.0/chats/${encodeURIComponent(chatId)}/messages/7`);
    t.s.stop();
  });

  it('handles lifecycle events', async () => {
    vi.useFakeTimers({ now: Date.parse('2026-12-09T18:00:00Z') });
    const t = session({}, {
      'GET https://graph.microsoft.com/v1.0/chats/': () =>
        Response.json({
          value: [sampleMessage('9', 'after start', '2026-12-09T18:05:00Z'), sampleMessage('8', 'before start', '2026-12-09T17:00:00Z')],
        }),
    });
    await t.s.start();
    const life = (lifecycleEvent: string) => ({ clientState: t.s.clientState, lifecycleEvent });

    await t.s.handleLifecycle([life('reauthorizationRequired')]);
    expect(t.calls.at(-1)).toMatchObject({ method: 'PATCH', url: 'https://graph.microsoft.com/v1.0/subscriptions/sub-1' });

    await t.s.handleLifecycle([life('subscriptionRemoved')]);
    expect(t.calls.at(-1)).toMatchObject({ method: 'POST', url: 'https://graph.microsoft.com/v1.0/subscriptions' });

    await t.s.handleLifecycle([life('missed')]);
    expect(t.calls.at(-1)!.url).toContain('/messages?$top=50&$orderby=createdDateTime desc');
    expect(t.ingested.map((m) => m.text)).toEqual(['after start']);

    const before = t.calls.length;
    await t.s.handleLifecycle([{ clientState: 'forged', lifecycleEvent: 'subscriptionRemoved' }]);
    expect(t.calls.length).toBe(before);
    t.s.stop();
  });

  it('renews before expiry and recreates a subscription Graph has dropped', async () => {
    vi.useFakeTimers({ now: Date.parse('2026-12-09T18:00:00Z') });
    let patchStatus = 200;
    const t = session({}, {
      PATCH: () =>
        patchStatus === 200
          ? Response.json({ expirationDateTime: new Date(Date.now() + SUBSCRIPTION_MINUTES * 60_000).toISOString() })
          : Response.json({ error: { message: 'gone' } }, { status: 404 }),
    });
    await t.s.start();
    const count = (m: string) => t.calls.filter((c) => c.method === m).length;
    expect(count('POST')).toBe(1);

    await vi.advanceTimersByTimeAsync(SUBSCRIPTION_MINUTES * 60_000 - RENEW_BEFORE_MS - 1_000);
    expect(count('PATCH')).toBe(0);
    await vi.advanceTimersByTimeAsync(2_000);
    expect(count('PATCH')).toBe(1);
    const sent = Date.parse((t.calls.at(-1)!.body as { expirationDateTime: string }).expirationDateTime);
    expect(sent - Date.now()).toBeCloseTo(SUBSCRIPTION_MINUTES * 60_000, -4);

    patchStatus = 404;
    await vi.advanceTimersByTimeAsync(SUBSCRIPTION_MINUTES * 60_000);
    expect(count('PATCH')).toBe(2);
    expect(count('POST')).toBe(2);
    t.s.stop();
    await vi.advanceTimersByTimeAsync(SUBSCRIPTION_MINUTES * 60_000 * 2);
    expect(count('PATCH')).toBe(2);
  });

  it('retries with a plain status when Graph refuses', async () => {
    vi.useFakeTimers({ now: Date.parse('2026-12-09T18:00:00Z') });
    const t = session({}, { 'POST https://graph.microsoft.com/v1.0/subscriptions': () => Response.json({ error: { message: 'Forbidden' } }, { status: 403 }) });
    await t.s.start();
    expect(t.statuses.at(-1)![0]).toBe('error');
    expect(t.statuses.at(-1)![1]).toMatch(/refused access .*Retrying in 30s/);
    expect(t.statuses.flat().join(' ')).not.toContain('s3cret');
    await vi.advanceTimersByTimeAsync(30_000);
    expect(t.calls.filter((c) => c.method === 'POST')).toHaveLength(2);
    t.s.stop();
  });
});

describe('teams webhook routes', () => {
  async function setup() {
    const t = testContext();
    const ctx = { ...t.ctx, config: { ...t.ctx.config, publicUrl: 'https://meetdo.example.com' } };
    const event = createEvent(ctx, 'Town hall');
    const { connector } = createConnector(ctx, event.id, 'teams-graph', '', { ...baseCfg });
    const zoom = createConnector(ctx, event.id, 'zoom-webhook', '', { secretToken: 'x' }).connector;
    const app = Fastify();
    await enterpriseConnectorsModule.routes!(app, ctx);
    return { app, connector, zoom };
  }

  it('answers the validation handshake with the decoded token as text/plain', async () => {
    const { app, connector } = await setup();
    for (const path of [`/hooks/teams/${connector.id}`, `/hooks/teams/${connector.id}/lifecycle`]) {
      const res = await app.inject({
        method: 'POST',
        url: `${path}?validationToken=${encodeURIComponent('Validation: Testing client application reachability <script>')}`,
        headers: { 'content-type': 'text/plain; charset=utf-8' },
      });
      expect(res.statusCode).toBe(200);
      expect(res.headers['content-type']).toMatch(/^text\/plain/);
      expect(res.body).toBe('Validation: Testing client application reachability <script>');
    }
  });

  it('accepts notifications with 202 and hands them to the running session', async () => {
    const { app, connector, zoom } = await setup();
    const handled: unknown[] = [];
    teamsSessions.set(connector.id, { handleNotifications: async (items: unknown[]) => void handled.push(...items) } as unknown as TeamsSession);
    const res = await app.inject({ method: 'POST', url: `/hooks/teams/${connector.id}`, payload: { value: [{ clientState: 'x' }] } });
    expect(res.statusCode).toBe(202);
    expect(handled).toEqual([{ clientState: 'x' }]);
    teamsSessions.delete(connector.id);

    expect((await app.inject({ method: 'POST', url: `/hooks/teams/${zoom.id}`, payload: { value: [] } })).statusCode).toBe(404);
    expect((await app.inject({ method: 'POST', url: '/hooks/teams/nope', payload: {} })).statusCode).toBe(404);
  });
});
