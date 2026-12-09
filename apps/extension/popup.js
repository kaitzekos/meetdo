import { parseIngestUrl } from './src/queue.js';

const $ = (id) => document.getElementById(id);
const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
const contentFiles = chrome.runtime.getManifest().content_scripts[0].js;

/** The content script's view of this tab, or null when it is not running here. */
async function tabStatus() {
  try {
    return (await chrome.tabs.sendMessage(tab.id, { type: 'status' })) ?? null;
  } catch {
    return null;
  }
}

function show(el, visible) {
  el.hidden = !visible;
}

function showError(el, message) {
  el.textContent = message ?? '';
  show(el, Boolean(message));
}

async function render() {
  const { pairing } = await chrome.storage.local.get('pairing');
  const s = await chrome.storage.session.get({
    sent: 0,
    queue: [],
    lastError: null,
    lastSentAt: null,
  });
  const st = await tabStatus();

  show($('pair-section'), !pairing);
  show($('event-section'), Boolean(pairing));
  if (pairing) {
    $('event-host').textContent = new URL(pairing.origin).host;
    $('event-id').textContent = pairing.eventId;
  }

  let line;
  if (st?.capturing) {
    line = st.capturing.panelFound
      ? `Capturing ${st.capturing.label}. New messages are sent as they appear.`
      : `Capturing ${st.capturing.label}, waiting for the chat panel. Open the chat in the meeting.`;
  } else if (st?.detected) {
    line = st.panelAvailable
      ? `${st.detected.label} detected. Capture is off.`
      : `${st.detected.label} detected. Open the chat panel, then start capture.`;
  } else {
    line = 'No supported meeting chat on this tab. Use Pick the chat panel to choose it by hand.';
  }
  if (!pairing) line += ' Pair with an event first.';
  $('tab-status').textContent = line;

  show($('start'), Boolean(st?.detected && !st.capturing));
  show($('stop'), Boolean(st?.capturing));
  $('start').disabled = !pairing;
  $('pick').disabled = !pairing;

  $('sent').textContent = String(s.sent);
  $('waiting').textContent = String(s.queue.length);
  $('last-sent').textContent = s.lastSentAt ? new Date(s.lastSentAt).toLocaleTimeString() : 'never';
  showError($('last-error'), s.lastError);
}

$('pair-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const parsed = parseIngestUrl($('ingest-url').value);
  const token = $('ingest-token').value.trim();
  if (!parsed)
    return showError(
      $('pair-error'),
      'That is not a meetdo Ingest URL. It ends in /api/events/…/ingest.',
    );
  if (!token) return showError($('pair-error'), 'Paste the ingest token too.');
  // Ask for access to this one server only, while the click still counts as a user gesture.
  const granted = await chrome.permissions.request({ origins: [`${parsed.origin}/*`] });
  if (!granted)
    return showError(
      $('pair-error'),
      `meetdo needs permission to send messages to ${parsed.origin}.`,
    );
  const { pairing: old } = await chrome.storage.local.get('pairing');
  await chrome.storage.local.set({ pairing: { ...parsed, token } });
  await chrome.runtime.sendMessage({
    type: 'paired',
    sameEvent: old?.ingestUrl === parsed.ingestUrl,
  });
  $('pair-form').reset();
  showError($('pair-error'), null);
  await render();
});

$('unpair').addEventListener('click', async () => {
  const { pairing } = await chrome.storage.local.get('pairing');
  await chrome.storage.local.remove('pairing');
  if (pairing)
    await chrome.permissions.remove({ origins: [`${pairing.origin}/*`] }).catch(() => {});
  await render();
  $('ingest-url').focus();
});

$('start').addEventListener('click', async () => {
  await chrome.tabs.sendMessage(tab.id, { type: 'start' }).catch(() => {});
  await render();
});

$('stop').addEventListener('click', async () => {
  await chrome.tabs.sendMessage(tab.id, { type: 'stop' }).catch(() => {});
  await render();
});

$('pick').addEventListener('click', async () => {
  try {
    // On unsupported sites the content script is not there yet; opening this popup granted access to the tab.
    if (!(await tabStatus()))
      await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: contentFiles });
    await chrome.tabs.sendMessage(tab.id, { type: 'pick' });
    window.close(); // get out of the way so the operator can click the chat
  } catch (err) {
    showError($('tab-error'), `Cannot pick on this page: ${err.message}`);
  }
});

await render();
setInterval(render, 1000);
