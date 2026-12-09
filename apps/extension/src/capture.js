// Watches a chat panel and reports each new message once.
(() => {
  const ns = (globalThis.meetdo ??= { platforms: [] });
  if (ns.createCapture) return;

  /** 53-bit string hash (cyrb53), base 36. Enough to tell chat lines apart; not for security. */
  function hash(str) {
    let h1 = 0xdeadbeef;
    let h2 = 0x41c6ce57;
    for (let i = 0; i < str.length; i++) {
      const c = str.charCodeAt(i);
      h1 = Math.imul(h1 ^ c, 2654435761);
      h2 = Math.imul(h2 ^ c, 1597334677);
    }
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
    h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
    return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
  }

  /**
   * Remembers which messages were already emitted. A message with a platform id is known by that
   * id. Without one it is known by sender + text + minute, and the minute before also counts, so a
   * row React re-renders a few seconds later is not sent twice. With `strict`, any earlier message
   * with the same sender and text counts (used when a closed chat panel is reopened and re-renders
   * its history).
   */
  function createDeduper(limit = 5000) {
    const keys = new Set();
    const contents = new Set();
    const remember = (set, key) => {
      set.add(key);
      if (set.size > limit) set.delete(set.values().next().value);
    };
    return {
      /** The dedupe id for a new message, or null if it was already emitted. */
      check(platformId, msg, now, strict = false) {
        if (msg.id) {
          const key = `${platformId}:${msg.id.length > 150 ? hash(msg.id) : msg.id}`;
          if (keys.has(key)) return null;
          remember(keys, key);
          return key;
        }
        const content = hash(`${msg.senderName}\n${msg.text}`);
        const minute = Math.floor((msg.sentAt ?? now) / 60000);
        const key = (m) => `${platformId}:${content}:${m}`;
        if (keys.has(key(minute)) || keys.has(key(minute - 1)) || (strict && contents.has(content)))
          return null;
        remember(keys, key(minute));
        remember(contents, content);
        return key(minute);
      },
    };
  }

  const clean = (s, max) => s.replace(/\s+/g, ' ').trim().slice(0, max);

  /**
   * Observe `panel` with `platform`'s rules and call onMessages([...]) with new messages, already in
   * the ingest shape minus `connector`. Rows on screen at start are skipped unless `emitExisting`.
   */
  function createCapture({
    platform,
    panel,
    onMessages,
    dedupe = createDeduper(),
    emitExisting = false,
    now = () => Date.now(),
  }) {
    const done = new WeakSet();
    const senders = new WeakMap();

    function scan(emit, strict) {
      const out = [];
      let previousSender = '';
      for (const row of platform.rows(panel)) {
        if (done.has(row)) {
          previousSender = senders.get(row) ?? previousSender;
          continue;
        }
        let m = null;
        try {
          m = platform.readMessage(row);
        } catch (err) {
          console.warn('[meetdo] could not read a chat row', err);
        }
        if (!m) continue; // not a message, or not rendered yet: try again on the next change
        const senderName = clean(m.senderName || previousSender, 200);
        const text = clean(m.text, 2000);
        if (!senderName || !text) continue;
        previousSender = senderName;
        done.add(row);
        senders.set(row, senderName);
        const id = dedupe.check(
          platform.id,
          { id: m.id, senderName, text, sentAt: m.sentAt },
          now(),
          strict,
        );
        if (emit && id)
          out.push({
            platformMessageId: id,
            senderName,
            text,
            sentAt: Math.round(m.sentAt ?? now()),
          });
      }
      if (out.length) onMessages(out);
    }

    scan(emitExisting, true);
    let timer = 0;
    const observer = new MutationObserver(() => {
      timer ||= setTimeout(() => {
        timer = 0;
        scan(true, false);
      }, 150);
    });
    observer.observe(panel, { childList: true, subtree: true, characterData: true });
    return {
      stop() {
        observer.disconnect();
        clearTimeout(timer);
      },
    };
  }

  ns.hash = hash;
  ns.createDeduper = createDeduper;
  ns.createCapture = createCapture;
})();
