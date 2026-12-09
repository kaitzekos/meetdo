// Pure send-queue rules, shared by the service worker and the popup and covered by tests.

export const BATCH_DELAY_MS = 500;
export const MAX_BATCH = 200;
const MAX_ACKED = 5000;
const MAX_QUEUE = 10_000;

/** { origin, eventId, ingestUrl } from a pasted meetdo Ingest URL, or null if it is not one. */
export function parseIngestUrl(input) {
  let url;
  try {
    url = new URL(input.trim());
  } catch {
    return null;
  }
  const m = url.pathname.match(/^(.*)\/api\/events\/([^/]+)\/ingest\/?$/);
  if (!m || !/^https?:$/.test(url.protocol)) return null;
  return {
    origin: url.origin,
    eventId: decodeURIComponent(m[2]),
    ingestUrl: `${url.origin}${m[1]}/api/events/${m[2]}/ingest`,
  };
}

/** Queue plus newly captured messages, without ones already queued or already accepted by the server. */
export function addToQueue(state, messages) {
  const known = new Set([...state.acked, ...state.queue.map((m) => m.platformMessageId)]);
  const fresh = [];
  for (const m of messages) {
    if (!isValid(m) || known.has(m.platformMessageId)) continue;
    known.add(m.platformMessageId);
    fresh.push(m);
  }
  // Bounded so a long outage cannot fill session storage; the oldest messages give way.
  return { ...state, queue: [...state.queue, ...fresh].slice(-MAX_QUEUE) };
}

/** The next batch to send: the oldest messages first. */
export const takeBatch = (queue, max = MAX_BATCH) => queue.slice(0, max);

/** State after the server accepted `batch`: those leave the queue and are remembered so they are never sent again. */
export function markSent(state, batch) {
  const ids = new Set(batch.map((m) => m.platformMessageId));
  return {
    ...state,
    queue: state.queue.filter((m) => !ids.has(m.platformMessageId)),
    acked: [...state.acked, ...ids].slice(-MAX_ACKED),
  };
}

/** State after the server rejected `batch` as invalid: drop it so one bad message does not block the rest. */
export function dropBatch(state, batch) {
  const ids = new Set(batch.map((m) => m.platformMessageId));
  return { ...state, queue: state.queue.filter((m) => !ids.has(m.platformMessageId)) };
}

/** Wait before retry number `attempt` (1, 2, ...): 1s, 2s, 4s ... capped at 60s, with up to 20% jitter. */
export function retryDelay(attempt, random = Math.random) {
  const base = Math.min(60_000, 1000 * 2 ** Math.max(0, attempt - 1));
  return Math.round(base * (1 + random() * 0.2));
}

/** What to do with an HTTP status from the ingest endpoint. */
export function outcome(status) {
  if (status >= 200 && status < 300) return 'sent';
  if (status === 401 || status === 403 || status === 404) return 'unpaired'; // wrong token or event: retrying will not help
  if (status === 400 || status === 413 || status === 422) return 'invalid';
  return 'retry'; // 429, 5xx and anything unexpected
}

function isValid(m) {
  return (
    m &&
    m.connector === 'extension' &&
    typeof m.platformMessageId === 'string' &&
    m.platformMessageId.length > 0 &&
    m.platformMessageId.length <= 200 &&
    typeof m.senderName === 'string' &&
    m.senderName.length > 0 &&
    m.senderName.length <= 200 &&
    typeof m.text === 'string' &&
    m.text.length > 0 &&
    m.text.length <= 2000 &&
    Number.isInteger(m.sentAt) &&
    m.sentAt >= 0
  );
}
