import type { NormalizedChatMessage } from '@meetdo/shared';
import {
  backoffMs,
  CHECK_TIMEOUT_MS,
  delay,
  errText,
  fit,
  secs,
  str,
  type CheckResult,
  type Deps,
  type DriverHandle,
  type Sink,
} from './common';

/**
 * YouTube Live chat by polling liveChatMessages.list.
 * streamList is only documented as a gRPC stream (HTTP/2 + protobuf), so plain-HTTP polling is used.
 * Each poll costs 5 quota units; the default daily quota is 10,000 units.
 */
export interface YouTubeConfig {
  apiKey?: string;
  /** OAuth access token, only needed for private or members-only chats. */
  oauthToken?: string;
  /** Video ID or a watch / youtu.be / live link. */
  videoId?: string;
  liveChatId?: string;
  /** Minimum seconds between polls (default 5) to stretch the daily quota. */
  pollSeconds?: string | number;
}

const API = 'https://youtube.googleapis.com/youtube/v3';
const QUOTA_RETRY_MS = 15 * 60_000;
const WAIT_LIVE_MS = 60_000;

export function parseVideoId(input: string): string | undefined {
  const s = input.trim();
  const ID = /^[\w-]{11}$/;
  if (ID.test(s)) return s;
  try {
    const u = new URL(s.includes('://') ? s : `https://${s}`);
    const v = u.searchParams.get('v');
    if (v && ID.test(v)) return v;
    const m = u.hostname.endsWith('youtu.be')
      ? u.pathname.match(/^\/([\w-]{11})/)
      : u.pathname.match(/^\/(?:live|embed|shorts)\/([\w-]{11})/);
    return m?.[1];
  } catch {
    return undefined;
  }
}

interface LiveChatItem {
  id?: string;
  snippet?: {
    type?: string;
    authorChannelId?: string;
    publishedAt?: string;
    displayMessage?: string;
    textMessageDetails?: { messageText?: string };
    superChatDetails?: { userComment?: string };
    memberMilestoneChatDetails?: { userComment?: string };
  };
  authorDetails?: { channelId?: string; displayName?: string };
}

/** Maps a liveChatMessage resource. Only events that carry viewer text are kept. */
export function mapYouTubeMessage(item: LiveChatItem, now: number): NormalizedChatMessage | null {
  const s = item.snippet;
  if (!s) return null;
  const text =
    s.type === 'textMessageEvent'
      ? s.textMessageDetails?.messageText
      : s.type === 'superChatEvent'
        ? s.superChatDetails?.userComment
        : s.type === 'memberMilestoneChatEvent'
          ? s.memberMilestoneChatDetails?.userComment
          : undefined;
  if (!str(text)) return null;
  return fit({
    connector: 'youtube',
    platformMessageId: str(item.id),
    senderId: str(item.authorDetails?.channelId) ?? str(s.authorChannelId),
    senderName: str(item.authorDetails?.displayName) ?? 'YouTube viewer',
    text: text!,
    sentAt: (s.publishedAt && Date.parse(s.publishedAt)) || now,
  });
}

/** What to do after a failed YouTube API call. */
export type YouTubeErrorAction =
  | { kind: 'stop'; status: 'error' | 'quiet'; detail: string }
  | { kind: 'retry'; detail: string; waitMs: number | null }
  | { kind: 'resetPage' }
  | { kind: 'reresolve' };

export function classifyYouTubeError(httpStatus: number, body: unknown): YouTubeErrorAction {
  const err = (body as { error?: { message?: string; errors?: { reason?: string }[] } } | null)
    ?.error;
  const reason = err?.errors?.[0]?.reason ?? '';
  const message = str(err?.message) ?? `HTTP ${httpStatus}`;
  switch (reason) {
    case 'quotaExceeded':
    case 'dailyLimitExceeded':
      return {
        kind: 'retry',
        detail: `YouTube quota exceeded; retrying in ${secs(QUOTA_RETRY_MS)}. The daily quota resets at midnight Pacific time.`,
        waitMs: QUOTA_RETRY_MS,
      };
    case 'rateLimitExceeded':
    case 'userRateLimitExceeded':
      return { kind: 'retry', detail: 'YouTube asked us to slow down', waitMs: null };
    case 'liveChatEnded':
      return { kind: 'stop', status: 'quiet', detail: 'The YouTube live chat has ended.' };
    case 'liveChatDisabled':
      return {
        kind: 'stop',
        status: 'error',
        detail: 'Live chat is turned off for this YouTube stream.',
      };
    case 'liveChatNotFound':
      return { kind: 'reresolve' };
    case 'pageTokenInvalid':
      return { kind: 'resetPage' };
    case 'accessNotConfigured':
      return {
        kind: 'stop',
        status: 'error',
        detail: 'Enable "YouTube Data API v3" in the Google Cloud project that owns this API key.',
      };
    case 'forbidden':
      return {
        kind: 'stop',
        status: 'error',
        detail:
          'YouTube will not share this chat with this key. Private or members-only chats need an OAuth token from the channel.',
      };
  }
  if (httpStatus === 401) {
    return {
      kind: 'stop',
      status: 'error',
      detail:
        'YouTube rejected the OAuth token (expired or revoked). Paste a new one, or clear it to use the API key.',
    };
  }
  if (httpStatus === 400 && /api key/i.test(message)) {
    return {
      kind: 'stop',
      status: 'error',
      detail:
        'YouTube rejected the API key. Check it in Google Cloud Console → APIs & Services → Credentials.',
    };
  }
  if (httpStatus >= 500 || httpStatus === 429)
    return { kind: 'retry', detail: `YouTube is having trouble (${message})`, waitMs: null };
  return { kind: 'stop', status: 'error', detail: `YouTube error: ${message}` };
}

function readConfig(cfg: YouTubeConfig) {
  const apiKey = str(cfg.apiKey);
  const oauthToken = str(cfg.oauthToken);
  const fixedChatId = str(cfg.liveChatId);
  const videoInput = str(cfg.videoId);
  const videoId = videoInput ? parseVideoId(videoInput) : undefined;
  let problem: string | undefined;
  if (!apiKey && !oauthToken)
    problem = 'Add a YouTube API key (or an OAuth token for private chats).';
  else if (!fixedChatId && !videoId)
    problem = videoInput
      ? `"${videoInput}" is not a YouTube video ID or link.`
      : 'Add the video ID or link of the live stream.';
  return { apiKey, oauthToken, fixedChatId, videoId, problem };
}

function youtubeGet(
  apiKey: string | undefined,
  oauthToken: string | undefined,
  deps: Deps,
  signal?: AbortSignal,
) {
  return async (path: string, params: Record<string, string | undefined>) => {
    const url = new URL(API + path);
    for (const [k, v] of Object.entries(params)) if (v) url.searchParams.set(k, v);
    if (!oauthToken) url.searchParams.set('key', apiKey!);
    const res = await deps.fetch(url, {
      headers: oauthToken ? { Authorization: `Bearer ${oauthToken}` } : {},
      signal,
    });
    const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    return { ok: res.ok, status: res.status, body };
  };
}

/** One lookup (1 quota unit, or 5 with a fixed chat ID) to tell the operator whether these details will work. */
export async function checkYouTube(cfg: YouTubeConfig, deps: Deps): Promise<CheckResult> {
  const { apiKey, oauthToken, fixedChatId, videoId, problem } = readConfig(cfg);
  if (problem) return { ok: false, detail: problem };
  const get = youtubeGet(apiKey, oauthToken, deps, AbortSignal.timeout(CHECK_TIMEOUT_MS));
  try {
    const res = fixedChatId
      ? await get('/liveChat/messages', { liveChatId: fixedChatId, part: 'id', maxResults: '1' })
      : await get('/videos', { part: 'liveStreamingDetails', id: videoId });
    if (!res.ok) {
      const action = classifyYouTubeError(res.status, res.body);
      if (action.kind === 'stop' || action.kind === 'retry')
        return { ok: false, detail: action.detail };
      return {
        ok: false,
        detail: 'YouTube cannot find that live chat ID. Check it, or use the video ID instead.',
      };
    }
    if (fixedChatId) return { ok: true, detail: 'The key works and that live chat is open.' };
    const item = (
      res.body.items as
        | { liveStreamingDetails?: { activeLiveChatId?: string; actualEndTime?: string } }[]
        | undefined
    )?.[0];
    if (!item)
      return {
        ok: false,
        detail: `No YouTube video with ID ${videoId}. Check the video ID or link.`,
      };
    if (str(item.liveStreamingDetails?.activeLiveChatId))
      return { ok: true, detail: 'The key works and the stream’s live chat is open.' };
    if (item.liveStreamingDetails?.actualEndTime)
      return { ok: false, detail: 'This YouTube stream has ended; there is no live chat to read.' };
    return {
      ok: true,
      detail:
        'The key works. The stream is not live yet; meetdo will wait for it and start reading when it goes live.',
    };
  } catch (err) {
    return { ok: false, detail: `Can't reach YouTube (${errText(err)}).` };
  }
}

export function runYouTube(cfg: YouTubeConfig, sink: Sink, deps: Deps): DriverHandle {
  const ac = new AbortController();
  loop(cfg, sink, deps, ac.signal).catch((err) => {
    if (!ac.signal.aborted) sink.status('error', `YouTube connector stopped: ${errText(err)}`);
  });
  return { stop: () => ac.abort() };
}

async function loop(cfg: YouTubeConfig, sink: Sink, deps: Deps, signal: AbortSignal) {
  const { apiKey, oauthToken, fixedChatId, videoId, problem } = readConfig(cfg);
  const minPollMs = Math.max(1, Number(cfg.pollSeconds) || 5) * 1000;
  if (problem) return sink.status('error', problem);
  const get = youtubeGet(apiKey, oauthToken, deps, signal);

  let chatId = fixedChatId;
  let pageToken: string | undefined;
  let failures = 0;
  let healthy = false;
  const report = (status: 'error' | 'quiet', detail: string) => {
    healthy = false;
    sink.status(status, detail);
  };

  while (!signal.aborted) {
    let wait = minPollMs;
    try {
      const res = chatId
        ? await get('/liveChat/messages', {
            liveChatId: chatId,
            part: 'id,snippet,authorDetails',
            pageToken,
          })
        : await get('/videos', { part: 'liveStreamingDetails', id: videoId });
      if (signal.aborted) return;

      if (!res.ok) {
        const action = classifyYouTubeError(res.status, res.body);
        if (action.kind === 'stop') return report(action.status, action.detail);
        if (action.kind === 'resetPage') pageToken = undefined;
        else if (action.kind === 'reresolve') {
          if (fixedChatId)
            return report(
              'error',
              'YouTube cannot find that live chat ID. Check it, or use the video ID instead.',
            );
          chatId = pageToken = undefined;
        } else {
          wait = action.waitMs ?? Math.max(minPollMs, backoffMs(failures++, deps.random));
          report(
            'error',
            action.waitMs ? action.detail : `${action.detail}; retrying in ${secs(wait)}.`,
          );
        }
      } else if (!chatId) {
        const item = (
          res.body.items as
            | { liveStreamingDetails?: { activeLiveChatId?: string; actualEndTime?: string } }[]
            | undefined
        )?.[0];
        if (!item)
          return report(
            'error',
            `No YouTube video with ID ${videoId}. Check the video ID or link.`,
          );
        chatId = str(item.liveStreamingDetails?.activeLiveChatId);
        if (!chatId) {
          if (item.liveStreamingDetails?.actualEndTime)
            return report('quiet', 'This YouTube stream has ended; there is no live chat to read.');
          report('quiet', 'Waiting for the stream to go live; checking again every minute.');
          wait = WAIT_LIVE_MS;
        } else wait = 0;
      } else {
        failures = 0;
        if (!healthy) {
          healthy = true;
          sink.status('connected', 'Reading YouTube live chat.');
        }
        const now = Date.now();
        const batch = ((res.body.items as LiveChatItem[] | undefined) ?? [])
          .map((i) => mapYouTubeMessage(i, now))
          .filter((m) => m !== null);
        if (batch.length) sink.messages(batch);
        pageToken = str(res.body.nextPageToken) ?? pageToken;
        if (res.body.offlineAt)
          return report('quiet', 'The YouTube stream went offline; stopped reading chat.');
        wait = Math.max(minPollMs, Number(res.body.pollingIntervalMillis) || 0);
      }
    } catch (err) {
      if (signal.aborted) return;
      wait = backoffMs(failures++, deps.random);
      report('error', `Can't reach YouTube (${errText(err)}); retrying in ${secs(wait)}.`);
    }
    await delay(wait, signal);
  }
}
