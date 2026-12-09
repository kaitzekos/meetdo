import { z } from 'zod';

/** Every connector turns platform messages into this one shape before ingest. */
export const connectorKinds = [
  'zoom-webhook',
  'zoom-rtms',
  'zoom-bot',
  'meeting-bot',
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

/**
 * Config fields a source cannot work without. Each entry is a group: one of its fields must be filled in.
 * Kinds that are not listed need no config (they receive chat pushed by the extension, a bot or a script).
 */
export const connectorRequirements: Partial<Record<ConnectorKind, string[][]>> = {
  'zoom-webhook': [['secretToken']],
  'zoom-rtms': [['clientId'], ['clientSecret'], ['secretToken']],
  youtube: [
    ['videoId', 'liveChatId'],
    ['apiKey', 'oauthToken'],
  ],
  twitch: [['broadcasterLogin', 'broadcasterId'], ['clientId'], ['userAccessToken']],
  discord: [['botToken'], ['channelId']],
  restream: [['accessToken', 'refreshToken']],
  'teams-graph': [['tenantId'], ['clientId'], ['clientSecret'], ['chatId']],
  facebook: [['pageAccessToken'], ['liveVideoId']],
  'meeting-bot': [['url']],
};

const filled = (v: unknown) =>
  typeof v === 'string' ? v.trim() !== '' : v !== undefined && v !== null;

/** The requirement groups this config leaves empty. */
export function missingConnectorFields(
  kind: ConnectorKind,
  config: Record<string, unknown>,
): string[][] {
  return (connectorRequirements[kind] ?? []).filter(
    (group) => !group.some((key) => filled(config[key])),
  );
}

/**
 * Where the meeting bot is, as it reports to the server. The connector card shows these as steps.
 * `left`, `refused` and `failed` end the run: the bot has gone and the source turns itself off.
 */
export const botStates = [
  'starting',
  'joining',
  'waiting',
  'reading',
  'left',
  'refused',
  'failed',
] as const;
export type BotState = (typeof botStates)[number];
export const botStateDone = (s: BotState) => s === 'left' || s === 'refused' || s === 'failed';

export const botStatusSchema = z.object({
  state: z.enum(botStates),
  /** A plain sentence for the operator, such as why the bot could not get in. */
  detail: z.string().max(500).optional(),
});
export type BotStatus = z.infer<typeof botStatusSchema>;
