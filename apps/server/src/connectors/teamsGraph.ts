import {
  constants,
  createDecipheriv,
  createHash,
  createHmac,
  createPrivateKey,
  privateDecrypt,
  randomBytes,
  timingSafeEqual,
} from 'node:crypto';
import type { NormalizedChatMessage } from '@meetdo/shared';

/** Microsoft Teams meeting chat through Microsoft Graph change notifications. */
export interface TeamsGraphConfig {
  tenantId: string;
  clientId: string;
  clientSecret: string;
  /** Meeting chat thread id, e.g. 19:meeting_…@thread.v2 */
  chatId: string;
  /** Optional: with both, Graph sends encrypted message content (no extra fetch per message). */
  certificatePem?: string;
  privateKeyPem?: string;
  /** Written by the driver: the subscription clientState and the live subscription id. */
  notificationSecret?: string;
  subscriptionId?: string;
}

const GRAPH = 'https://graph.microsoft.com/v1.0';
/** chatMessage subscriptions may last up to 3 days; anything over 1 hour needs a lifecycle URL, which we always send. */
export const SUBSCRIPTION_MINUTES = 180;
export const RENEW_BEFORE_MS = 15 * 60_000;
const RETRY_MS = [30_000, 60_000, 120_000, 300_000, 600_000];

const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : undefined);

/** Returns a plain sentence for the operator when the config cannot work, else null. */
export function teamsConfigProblem(
  cfg: Partial<TeamsGraphConfig>,
  publicUrl: string | null,
): string | null {
  if (!publicUrl || !publicUrl.startsWith('https://'))
    return "Set PUBLIC_URL to this server's public https address";
  if (!str(cfg.tenantId) || !str(cfg.clientId) || !str(cfg.clientSecret) || !str(cfg.chatId))
    return 'Fill in the tenant id, client id, client secret and meeting chat id.';
  if (!/^19:[^\s/?#]+$/.test(cfg.chatId!.trim()))
    return 'The meeting chat id should look like 19:meeting_…@thread.v2';
  if (Boolean(str(cfg.certificatePem)) !== Boolean(str(cfg.privateKeyPem)))
    return 'Give both the certificate and its private key, or neither.';
  if (str(cfg.privateKeyPem)) {
    try {
      createPrivateKey(cfg.privateKeyPem!);
    } catch {
      return 'The private key is not a valid PEM key.';
    }
  }
  return null;
}

const ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
};

/** Teams message bodies are HTML. Keep the visible text (emoji alt text, mention names), drop the markup. */
export function stripHtml(html: string): string {
  return html
    .replace(/<emoji\b[^>]*?\balt="([^"]*)"[^>]*>/gi, ' $1 ')
    .replace(/<(br|\/p|\/div|\/li|\/h\d)\b[^>]*>/gi, ' ')
    .replace(/<[^>]*>/g, '')
    .replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
      if (e[0] !== '#') return ENTITIES[e.toLowerCase()] ?? m;
      const code = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : Number(e.slice(1));
      return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : m;
    })
    .replace(/\s+/g, ' ')
    .trim();
}

interface TeamsChatMessage {
  id?: string;
  messageType?: string;
  createdDateTime?: string;
  deletedDateTime?: string | null;
  from?: { user?: { id?: string; displayName?: string | null } | null } | null;
  body?: { contentType?: string; content?: string };
}

/** Maps a Graph chatMessage to a normalized message; null for system events, bots, deleted or empty messages. */
export function mapTeamsMessage(raw: unknown, nowMs: number): NormalizedChatMessage | null {
  const m = (raw ?? {}) as TeamsChatMessage;
  if (!str(m.id) || m.messageType !== 'message' || m.deletedDateTime) return null;
  const userId = str(m.from?.user?.id);
  if (!userId) return null;
  const content = m.body?.content ?? '';
  const text = (m.body?.contentType === 'html' ? stripHtml(content) : content.trim()).slice(
    0,
    2000,
  );
  if (!text) return null;
  const sentAt = Date.parse(m.createdDateTime ?? '');
  return {
    connector: 'teams-graph',
    platformMessageId: m.id!.slice(0, 200),
    senderId: userId.slice(0, 200),
    // Graph sometimes returns a null displayName (e.g. external users).
    senderName: (str(m.from?.user?.displayName) ?? 'Teams attendee').slice(0, 200),
    text,
    sentAt: Number.isFinite(sentAt) ? sentAt : nowMs,
  };
}

export interface EncryptedContent {
  data: string;
  dataKey: string;
  dataSignature: string;
  encryptionCertificateId?: string;
}

/**
 * Decrypts rich notification content: RSA-OAEP (SHA-1) unwraps the AES key, HMAC-SHA256 of the encrypted
 * bytes must match dataSignature, then AES-256-CBC (PKCS7) with the IV taken from the key's first 16 bytes.
 */
export function decryptResourceData(enc: EncryptedContent, privateKeyPem: string): unknown {
  const key = privateDecrypt(
    { key: privateKeyPem, padding: constants.RSA_PKCS1_OAEP_PADDING, oaepHash: 'sha1' },
    Buffer.from(enc.dataKey, 'base64'),
  );
  const data = Buffer.from(enc.data, 'base64');
  const expected = createHmac('sha256', key).update(data).digest();
  const given = Buffer.from(enc.dataSignature ?? '', 'base64');
  if (expected.length !== given.length || !timingSafeEqual(expected, given))
    throw new Error('Notification signature mismatch');
  const decipher = createDecipheriv('aes-256-cbc', key, key.subarray(0, 16));
  return JSON.parse(Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8'));
}

/** Base64 DER of a PEM certificate, as Graph's encryptionCertificate expects. */
export const certificateBase64 = (pem: string) =>
  pem.replace(/-----(BEGIN|END) CERTIFICATE-----/g, '').replace(/\s+/g, '');

export class GraphError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

export interface TeamsNotification {
  clientState?: string;
  changeType?: string;
  lifecycleEvent?: string;
  subscriptionId?: string;
  resourceData?: { id?: string };
  encryptedContent?: EncryptedContent;
}

export interface TeamsSessionDeps {
  fetch: typeof fetch;
  now(): number;
  /** Persist driver state into the connector config. */
  save(patch: Partial<TeamsGraphConfig>): void;
  status(status: 'connected' | 'error', detail: string): void;
  ingest(messages: NormalizedChatMessage[]): void;
}

/** One running Teams connector: owns the Graph subscription (create, renew, recreate, delete). */
export class TeamsSession {
  readonly clientState = randomBytes(32).toString('base64url');
  private readonly startedAt: number;
  private readonly rich: boolean;
  private subscriptionId: string | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private token: { value: string; expiresAt: number } | null = null;
  private failures = 0;
  private stopped = false;
  private readonly seen = new Set<string>();

  constructor(
    private readonly cfg: TeamsGraphConfig,
    private readonly hookBase: string,
    private readonly deps: TeamsSessionDeps,
  ) {
    this.startedAt = deps.now();
    this.rich = Boolean(str(cfg.certificatePem) && str(cfg.privateKeyPem));
  }

  async start(): Promise<void> {
    // A previous run (or crash) may have left a subscription; Graph rejects duplicates for the same resource.
    if (this.cfg.subscriptionId)
      await this.graph(
        'DELETE',
        `/subscriptions/${encodeURIComponent(this.cfg.subscriptionId)}`,
      ).catch(() => {});
    if (this.stopped) return;
    this.deps.save({ notificationSecret: this.clientState });
    await this.subscribe();
  }

  stop(): void {
    this.stopped = true;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    const id = this.subscriptionId;
    this.subscriptionId = null;
    if (id) void this.graph('DELETE', `/subscriptions/${encodeURIComponent(id)}`).catch(() => {});
  }

  /** Constant-time clientState check: the only proof a notification came from our subscription. */
  validState(given: unknown): boolean {
    if (typeof given !== 'string') return false;
    const a = Buffer.from(given);
    const b = Buffer.from(this.clientState);
    return a.length === b.length && timingSafeEqual(a, b);
  }

  async handleNotifications(items: TeamsNotification[]): Promise<void> {
    const out: NormalizedChatMessage[] = [];
    for (const n of items) {
      if (!this.validState(n.clientState) || n.changeType !== 'created') continue;
      const id = str(n.resourceData?.id);
      if (!id || this.seen.has(id)) continue;
      this.remember(id);
      try {
        const raw =
          n.encryptedContent && this.rich
            ? decryptResourceData(n.encryptedContent, this.cfg.privateKeyPem!)
            : await this.graph(
                'GET',
                `/chats/${encodeURIComponent(this.cfg.chatId.trim())}/messages/${encodeURIComponent(id)}`,
              );
        const msg = mapTeamsMessage(raw, this.deps.now());
        if (msg) out.push(msg);
      } catch (err) {
        this.seen.delete(id);
        if (!this.stopped)
          this.deps.status(
            'error',
            `Could not read a chat message. ${describeGraphError(err, this.hookBase)}`,
          );
      }
    }
    if (out.length && !this.stopped) this.deps.ingest(out);
  }

  async handleLifecycle(items: TeamsNotification[]): Promise<void> {
    for (const n of items) {
      if (!this.validState(n.clientState) || this.stopped) continue;
      if (n.lifecycleEvent === 'reauthorizationRequired')
        await this.renew(); // PATCH reauthorizes and renews in one call
      else if (n.lifecycleEvent === 'subscriptionRemoved') {
        this.subscriptionId = null;
        await this.subscribe();
      } else if (n.lifecycleEvent === 'missed') await this.backfill();
    }
  }

  private remember(id: string) {
    this.seen.add(id);
    if (this.seen.size > 5000) this.seen.delete(this.seen.values().next().value!);
  }

  private async subscribe(): Promise<void> {
    if (this.stopped) return;
    try {
      const body: Record<string, unknown> = {
        changeType: 'created',
        notificationUrl: this.hookBase,
        lifecycleNotificationUrl: `${this.hookBase}/lifecycle`,
        resource: `/chats/${this.cfg.chatId.trim()}/messages`,
        expirationDateTime: this.expiry(),
        clientState: this.clientState,
        includeResourceData: this.rich,
      };
      if (this.rich) {
        const b64 = certificateBase64(this.cfg.certificatePem!);
        body.encryptionCertificate = b64;
        body.encryptionCertificateId = `meetdo-${createHash('sha256').update(b64).digest('hex').slice(0, 32)}`;
      }
      const sub = await this.graph<{ id: string; expirationDateTime: string }>(
        'POST',
        '/subscriptions',
        body,
      );
      if (this.stopped) {
        void this.graph('DELETE', `/subscriptions/${encodeURIComponent(sub.id)}`).catch(() => {});
        return;
      }
      this.subscriptionId = sub.id;
      this.deps.save({ subscriptionId: sub.id });
      this.failures = 0;
      this.deps.status(
        'connected',
        `Subscribed to the meeting chat${this.rich ? ' with encrypted content' : ''}. Waiting for messages.`,
      );
      this.scheduleRenewal(sub.expirationDateTime);
    } catch (err) {
      this.retry(err, () => this.subscribe());
    }
  }

  private async renew(): Promise<void> {
    if (this.stopped) return;
    if (!this.subscriptionId) return this.subscribe();
    try {
      const sub = await this.graph<{ expirationDateTime: string }>(
        'PATCH',
        `/subscriptions/${encodeURIComponent(this.subscriptionId)}`,
        {
          expirationDateTime: this.expiry(),
        },
      );
      this.failures = 0;
      this.scheduleRenewal(sub.expirationDateTime);
    } catch (err) {
      if (err instanceof GraphError && err.status === 404) {
        this.subscriptionId = null;
        return this.subscribe();
      }
      this.retry(err, () => this.renew());
    }
  }

  /** After a "missed" lifecycle event: re-read the latest messages sent since this connector started. */
  private async backfill(): Promise<void> {
    try {
      const list = await this.graph<{ value?: unknown[] }>(
        'GET',
        `/chats/${encodeURIComponent(this.cfg.chatId.trim())}/messages?$top=50&$orderby=createdDateTime desc`,
      );
      const msgs = (list.value ?? [])
        .map((m) => mapTeamsMessage(m, this.deps.now()))
        .filter((m): m is NormalizedChatMessage => m !== null && m.sentAt >= this.startedAt);
      if (msgs.length && !this.stopped) this.deps.ingest(msgs);
    } catch (err) {
      if (!this.stopped)
        this.deps.status(
          'error',
          `Could not catch up on missed messages. ${describeGraphError(err, this.hookBase)}`,
        );
    }
  }

  private expiry() {
    return new Date(this.deps.now() + SUBSCRIPTION_MINUTES * 60_000).toISOString();
  }

  private scheduleRenewal(expirationDateTime: string) {
    const expiresAt = Date.parse(expirationDateTime);
    const at = Number.isFinite(expiresAt)
      ? expiresAt - RENEW_BEFORE_MS
      : this.deps.now() + (SUBSCRIPTION_MINUTES * 60_000 - RENEW_BEFORE_MS);
    this.schedule(at - this.deps.now(), () => this.renew());
  }

  private retry(err: unknown, again: () => Promise<void>) {
    if (this.stopped) return;
    const delay = RETRY_MS[Math.min(this.failures, RETRY_MS.length - 1)]!;
    this.failures++;
    this.deps.status(
      'error',
      `${describeGraphError(err, this.hookBase)} Retrying in ${Math.round(delay / 1000)}s.`,
    );
    this.schedule(delay, again);
  }

  private schedule(ms: number, fn: () => Promise<void>) {
    if (this.timer) clearTimeout(this.timer);
    if (this.stopped) return;
    this.timer = setTimeout(
      () => {
        this.timer = null;
        void fn();
      },
      Math.max(1_000, ms),
    );
    this.timer.unref?.();
  }

  /** Signs in and reads one message of the chat, for "Test connection". Throws what graph() throws. */
  async probe(): Promise<void> {
    await this.graph('GET', `/chats/${encodeURIComponent(this.cfg.chatId.trim())}/messages?$top=1`);
  }

  private async accessToken(): Promise<string> {
    if (this.token && this.token.expiresAt - 60_000 > this.deps.now()) return this.token.value;
    const res = await this.deps.fetch(
      `https://login.microsoftonline.com/${encodeURIComponent(this.cfg.tenantId.trim())}/oauth2/v2.0/token`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          client_id: this.cfg.clientId.trim(),
          client_secret: this.cfg.clientSecret.trim(),
          scope: 'https://graph.microsoft.com/.default',
          grant_type: 'client_credentials',
        }),
        signal: AbortSignal.timeout(30_000),
      },
    );
    const json = (await res.json().catch(() => ({}))) as {
      access_token?: string;
      expires_in?: number;
      error_description?: string;
    };
    if (!res.ok || !json.access_token) {
      // error_description carries the AADSTS code and reason, never the secret.
      const why = str(json.error_description)?.split(/\r?\n/)[0]?.slice(0, 200);
      throw new GraphError(
        401,
        `Microsoft sign-in failed${why ? ` (${why})` : ''}. Check the tenant id, client id and client secret.`,
      );
    }
    this.token = {
      value: json.access_token,
      expiresAt: this.deps.now() + (json.expires_in ?? 3600) * 1000,
    };
    return json.access_token;
  }

  private async graph<T = unknown>(method: string, path: string, body?: unknown): Promise<T> {
    const token = await this.accessToken();
    const res = await this.deps.fetch(GRAPH + path, {
      method,
      headers: {
        authorization: `Bearer ${token}`,
        ...(body ? { 'content-type': 'application/json' } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
      // Creating a subscription waits for Graph to validate both hook URLs.
      signal: AbortSignal.timeout(30_000),
    });
    if (res.status === 204) return undefined as T;
    const json = (await res.json().catch(() => ({}))) as { error?: { message?: string } };
    if (!res.ok)
      throw new GraphError(res.status, str(json.error?.message)?.slice(0, 300) ?? res.statusText);
    return json as T;
  }
}

/** A plain sentence for the dashboard. */
export function describeGraphError(err: unknown, hookBase: string): string {
  if (!(err instanceof GraphError))
    return `Could not reach Microsoft (${err instanceof Error ? err.message : 'network error'}).`;
  if (err.message.startsWith('Microsoft sign-in failed')) return err.message;
  if (err.status === 401 || err.status === 403)
    return `Microsoft Graph refused access (${err.status}: ${err.message}). Check that the app has the Chat.Read.All application permission with admin consent.`;
  if (err.status === 404)
    return 'Microsoft Graph could not find that chat. Check the meeting chat id.';
  if (err.status === 400 && /validat/i.test(err.message))
    return `Microsoft could not validate ${hookBase} (${err.message}). Check that PUBLIC_URL is this server's public https address.`;
  return `Microsoft Graph error ${err.status}: ${err.message}`;
}

/** "Test connection": config shape, Microsoft sign-in, then one read of the chat (which needs admin consent for Chat.Read.All). */
export async function checkTeams(
  cfg: Partial<TeamsGraphConfig>,
  publicUrl: string | null,
  fetchFn: typeof fetch,
): Promise<{ ok: boolean; detail: string }> {
  const problem = teamsConfigProblem(cfg, publicUrl);
  if (problem) return { ok: false, detail: problem };
  const hookBase = `${publicUrl}/hooks/teams`;
  const session = new TeamsSession(cfg as TeamsGraphConfig, hookBase, {
    fetch: fetchFn,
    now: Date.now,
    save() {},
    status() {},
    ingest() {},
  });
  try {
    await session.probe();
    return { ok: true, detail: 'Signed in to Microsoft and read this meeting chat.' };
  } catch (err) {
    return { ok: false, detail: describeGraphError(err, hookBase) };
  }
}
