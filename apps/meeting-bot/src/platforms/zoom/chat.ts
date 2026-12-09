import type { NormalizedChatMessage } from '@meetdo/shared';

/** The Meeting SDK's `chat-on-message` payload (ChatMessage | ChatRecord in embedded.d.ts). */
export interface SdkChatPayload {
  id?: string;
  message?: string | string[];
  file?: unknown;
  sender?: { name?: string; userId?: number };
  receiver?: { name?: string; userId?: number };
  timestamp?: number;
}

/** Maps a received chat message, or null for the bot's own messages and file-only messages. */
export function mapSdkChat(
  p: SdkChatPayload,
  opts: { selfUserId?: number; meetingNumber: string; nowMs?: number },
): NormalizedChatMessage | null {
  if (opts.selfUserId !== undefined && p.sender?.userId === opts.selfUserId) return null;
  const text = (Array.isArray(p.message) ? p.message.join('\n') : (p.message ?? '')).trim();
  if (!text) return null;
  const senderName = p.sender?.name?.trim() || 'Zoom attendee';
  const userId = typeof p.sender?.userId === 'number' ? String(p.sender.userId) : undefined;
  const ts =
    typeof p.timestamp === 'number' && p.timestamp > 0 ? p.timestamp : (opts.nowMs ?? Date.now());
  const sentAt = Math.trunc(ts < 1e12 ? ts * 1000 : ts);
  return {
    connector: 'meeting-bot',
    platformMessageId: (
      p.id?.trim() || `${opts.meetingNumber}:${userId ?? senderName}:${sentAt}:${text}`
    ).slice(0, 200),
    // Zoom user ids are per-session: they change when someone rejoins. The SDK does not expose emails.
    senderId: userId,
    senderName: senderName.slice(0, 200),
    text: text.slice(0, 2000),
    sentAt,
  };
}
