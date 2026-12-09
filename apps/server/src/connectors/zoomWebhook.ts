import { createHmac, timingSafeEqual } from 'node:crypto';
import type { NormalizedChatMessage } from '@meetdo/shared';

/** Zoom "Secret Token" from the app's Feature > Event Subscriptions page. */
export interface ZoomWebhookConfig {
  secretToken: string;
}

const hmac = (secret: string, data: string) => createHmac('sha256', secret).update(data).digest('hex');

/** Verifies x-zm-signature: v0=HMAC_SHA256(secret, "v0:{timestamp}:{rawBody}"). Rejects stale timestamps. */
export function verifyZoomSignature(
  secret: string,
  rawBody: string,
  timestamp: string | undefined,
  signature: string | undefined,
  nowMs = Date.now(),
): boolean {
  if (!timestamp || !signature) return false;
  const ts = Number(timestamp);
  const tsMs = ts > 1e12 ? ts : ts * 1000;
  if (!Number.isFinite(ts) || Math.abs(nowMs - tsMs) > 5 * 60_000) return false;
  const expected = Buffer.from(`v0=${hmac(secret, `v0:${timestamp}:${rawBody}`)}`);
  const given = Buffer.from(signature);
  return expected.length === given.length && timingSafeEqual(expected, given);
}

/** Response to Zoom's endpoint.url_validation challenge. */
export function urlValidationResponse(secret: string, plainToken: string) {
  return { plainToken, encryptedToken: hmac(secret, plainToken) };
}

interface ZoomChatPayload {
  event?: string;
  event_ts?: number;
  payload?: {
    object?: {
      id?: string | number;
      uuid?: string;
      chat_message?: Record<string, unknown>;
    };
  };
}

const CHAT_EVENTS = new Set(['webinar.chat_message_sent', 'meeting.chat_message_sent']);

const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : undefined);

/** Maps a Zoom in-meeting/in-webinar chat event to a normalized message, or null for other events. */
export function mapZoomChatEvent(body: ZoomChatPayload): NormalizedChatMessage | null {
  if (!body.event || !CHAT_EVENTS.has(body.event)) return null;
  const chat = body.payload?.object?.chat_message;
  if (!chat) return null;
  const text = str(chat.message_content) ?? str(chat.message);
  const senderName = str(chat.sender_name) ?? 'Zoom attendee';
  if (!text) return null;
  const dateTime = str(chat.date_time);
  const sentAt = dateTime ? Date.parse(dateTime) : (body.event_ts ?? Date.now());
  const messageId = str(chat.message_id) ?? str(chat.id);
  return {
    connector: 'zoom-webhook',
    platformMessageId: messageId ?? `${body.payload?.object?.uuid ?? ''}:${sentAt}:${senderName}:${text}`.slice(0, 200),
    senderEmail: str(chat.sender_email),
    // Zoom session ids change between joins; email (when present) is the stronger identity.
    senderId: str(chat.sender_email) ? undefined : str(chat.sender_session_id),
    senderName,
    text: text.slice(0, 2000),
    sentAt: Number.isFinite(sentAt) ? sentAt : Date.now(),
  };
}
