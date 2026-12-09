// Service worker: queues captured messages and posts them to the paired meetdo server.
// The queue lives in memory and is mirrored to chrome.storage.session after every change, so
// unsent messages survive Chrome stopping this worker when idle (but not an extension reload or
// browser restart, which clear session storage). All queue work runs one step at a time through `serial`.
import {
  BATCH_DELAY_MS,
  addToQueue,
  dropBatch,
  markSent,
  outcome,
  retryDelay,
  takeBatch,
} from './src/queue.js';

const defaults = {
  queue: [],
  acked: [],
  attempt: 0,
  sent: 0,
  lastError: null,
  lastSentAt: null,
  captures: {},
};
let state = null; // in-memory copy of chrome.storage.session; null until loaded
let chain = Promise.resolve();
let timer = 0;

const serial = (fn) => (chain = chain.then(fn).catch((err) => console.error('[meetdo]', err)));

async function load() {
  state ??= await chrome.storage.session.get(defaults);
  return state;
}
async function save(next) {
  state = next;
  await chrome.storage.session.set(next);
}

function schedule(ms) {
  clearTimeout(timer);
  timer = setTimeout(() => {
    timer = 0;
    serial(flush);
  }, ms);
  // Backup in case the service worker is stopped while waiting (alarms fire at most every 30s).
  if (ms > BATCH_DELAY_MS)
    chrome.alarms.create('flush', { delayInMinutes: Math.max(0.5, ms / 60000) });
}

async function flush() {
  const s = await load();
  const { pairing } = await chrome.storage.local.get('pairing');
  if (!pairing || !s.queue.length) return;
  const batch = takeBatch(s.queue);
  let status;
  try {
    const res = await fetch(pairing.ingestUrl, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${pairing.token}` },
      body: JSON.stringify({ messages: batch }),
      signal: AbortSignal.timeout(15_000),
    });
    status = res.status;
  } catch (err) {
    status = 0;
    console.warn('[meetdo] send failed', err);
  }
  const result = status ? outcome(status) : 'retry';
  if (result === 'sent') {
    const next = {
      ...markSent(s, batch),
      attempt: 0,
      sent: s.sent + batch.length,
      lastError: null,
      lastSentAt: Date.now(),
    };
    await save(next);
    if (next.queue.length) schedule(0);
  } else if (result === 'invalid') {
    const next = {
      ...dropBatch(s, batch),
      lastError: `The server refused ${batch.length} message(s) as invalid (HTTP ${status}).`,
    };
    await save(next);
    if (next.queue.length) schedule(BATCH_DELAY_MS);
  } else if (result === 'unpaired') {
    // Keep the queue and stop sending (attempt > 0) until the operator pairs again.
    await save({
      ...s,
      attempt: 1,
      lastError: `The server refused the token (HTTP ${status}). Pair again with the current Ingest URL and token.`,
    });
  } else {
    const attempt = s.attempt + 1;
    const why = status ? `Server error (HTTP ${status})` : 'Cannot reach the server';
    await save({ ...s, attempt, lastError: `${why}. Retrying, ${s.queue.length} waiting.` });
    schedule(retryDelay(attempt));
  }
}

async function enqueue(messages) {
  const s = await load();
  const next = addToQueue(s, messages);
  if (next.queue.length === s.queue.length) return;
  await save(next);
  if (!timer && s.attempt === 0) schedule(BATCH_DELAY_MS);
}

async function setCapture(tabId, capture) {
  const s = await load();
  const captures = { ...s.captures };
  if (capture) captures[tabId] = capture;
  else delete captures[tabId];
  await save({ ...s, captures });
  await chrome.action.setBadgeText({ tabId, text: capture ? 'ON' : '' });
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  const tabId = sender.tab?.id;
  switch (msg?.type) {
    case 'messages':
      serial(() => enqueue(msg.messages));
      return false;
    case 'capture': // a content script started or stopped capturing in its tab
      if (tabId !== undefined) serial(() => setCapture(tabId, msg.capture));
      return false;
    case 'hello': // a content script loaded: should it resume capturing after a page reload?
      serial(async () => sendResponse((await load()).captures[tabId] ?? null));
      return true;
    case 'paired': // the popup saved a pairing; a different event starts with an empty queue
      serial(async () => {
        const s = await load();
        await save({ ...s, queue: msg.sameEvent ? s.queue : [], attempt: 0, lastError: null });
        schedule(0);
      });
      return false;
    default:
      return false;
  }
});

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === 'flush') serial(flush);
});

chrome.tabs.onRemoved.addListener((tabId) => serial(() => setCapture(tabId, null).catch(() => {})));

chrome.action.setBadgeBackgroundColor({ color: '#ff48b0' });
chrome.action.setBadgeTextColor({ color: '#1b1b24' });

// Send anything left over from before a restart.
serial(async () => {
  if ((await load()).queue.length) schedule(BATCH_DELAY_MS);
});
