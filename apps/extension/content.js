// Runs in the meeting tab: finds the chat panel, captures new messages, hands them to the service worker.
// Loaded automatically on the supported platforms (manifest.json) and injected on demand elsewhere
// when the operator picks a chat panel.
(() => {
  const ns = globalThis.meetdo;
  if (ns.contentLoaded) return;
  ns.contentLoaded = true;

  const generic = ns.platforms.find((p) => p.id === 'generic');
  const detected = ns.platforms.find((p) => p.id !== 'generic' && p.matches(location.href)) ?? null;
  const dedupe = ns.createDeduper();

  let platform = null; // platform being captured, null when off
  let picked = null; // element the operator picked, for the generic mode
  let panel = null;
  let capture = null;
  let attachedOnce = false;
  let watch = 0;

  /** Keep a capture attached to the current chat panel; meeting apps unmount it when the chat is closed. */
  function attach() {
    const next = picked ?? platform.findPanel(document);
    if (next && next === panel && next.isConnected) return;
    capture?.stop();
    capture = null;
    panel = next?.isConnected ? next : null;
    if (!panel) return;
    // The first time, skip what is already on screen. After that, a reopened panel may show
    // messages that arrived while it was closed, so send whatever has not been seen.
    capture = ns.createCapture({
      platform,
      panel,
      dedupe,
      emitExisting: attachedOnce,
      onMessages: send,
    });
    attachedOnce = true;
  }

  /** Message the service worker. After the extension is reloaded this old copy can no longer reach it, so it stops. */
  function post(msg) {
    try {
      chrome.runtime.sendMessage(msg).catch(() => {});
    } catch {
      clearInterval(watch);
      capture?.stop();
    }
  }

  function send(messages) {
    post({ type: 'messages', messages: messages.map((m) => ({ connector: 'extension', ...m })) });
  }

  function start(p, element = null) {
    stop(false);
    platform = p;
    picked = element;
    attach();
    watch = setInterval(attach, 2000);
    // A picked element cannot be found again after a reload, so only platform captures resume.
    post({ type: 'capture', capture: { platform: p.id, resume: !element } });
  }

  function stop(notify = true) {
    clearInterval(watch);
    capture?.stop();
    capture = panel = picked = platform = null;
    if (notify) post({ type: 'capture', capture: null });
  }

  function status() {
    return {
      detected: detected && { id: detected.id, label: detected.label },
      capturing: platform && { id: platform.id, label: platform.label, panelFound: Boolean(panel) },
      panelAvailable: Boolean(detected?.findPanel(document)),
    };
  }

  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    switch (msg?.type) {
      case 'status':
        sendResponse(status());
        break;
      case 'start':
        if (detected) start(detected);
        sendResponse(status());
        break;
      case 'stop':
        stop();
        sendResponse(status());
        break;
      case 'pick':
        ns.pickElement((el) => start(generic, el));
        sendResponse(status());
        break;
    }
    return false;
  });

  // Resume after a page reload if capture was on in this tab.
  (async () => {
    if (!detected) return;
    const previous = await chrome.runtime.sendMessage({ type: 'hello' }).catch(() => null);
    if (previous?.resume && previous.platform === detected.id) start(detected);
  })();
})();
