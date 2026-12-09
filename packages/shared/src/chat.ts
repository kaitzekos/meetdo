import { z } from 'zod';

/** Every connector turns platform messages into this one shape before ingest. */
export const connectorKinds = [
  'zoom-webhook',
  'zoom-rtms',
  'zoom-bot',
  'extension',
  'import',
  'youtube',
  'twitch',
  'discord',
  'restream',
  'teams-graph',
  'facebook',
  'meetdo',
] as const;
export type ConnectorKind = (typeof connectorKinds)[number];

export const normalizedChatMessageSchema = z.object({
  connector: z.enum(connectorKinds),
  /** Platform message id when the platform gives one; otherwise a content hash is derived. */
  platformMessageId: z.string().min(1).max(200).optional(),
  /** Stable platform user id when available (strongest identity). */
  senderId: z.string().max(200).optional(),
  senderEmail: z.string().max(320).optional(),
  senderName: z.string().min(1).max(200),
  text: z.string().min(1).max(2000),
  /** Epoch milliseconds when the message was sent on the platform. */
  sentAt: z.number().int().nonnegative(),
});
export type NormalizedChatMessage = z.infer<typeof normalizedChatMessageSchema>;

export const ingestBatchSchema = z.object({
  messages: z.array(normalizedChatMessageSchema).min(1).max(1000),
});
