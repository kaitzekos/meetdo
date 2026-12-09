// Google Meet (meet.google.com), in-call messages.
// Meet's class names are short generated codes that change often, so this leans on aria-labels and
// data-* attributes and keeps the known class codes only as late fallbacks. Messages come in groups:
// one header (name, time) and one or more message blocks. Best guess: verify against a live call.
(() => {
  const { pick, all, has, textOf, parseTime } = globalThis.meetdo.dom;

  const selectors = {
    // The list of messages in the side panel's chat tab.
    panel: [
      '[aria-label="Chat messages"]',
      '[aria-label="In-call messages"] [aria-live="polite"]',
      '[jsname="xySENc"]',
    ],
    // One message block.
    row: ['[data-message-id]', '[data-message-text]'],
    // The group around a run of messages from one person; carries the name and time.
    group: ['[data-sender-name]', '[data-sender-id]', '.Ss4fHf', '.GDhqjd'],
    // Display name inside the group header, when there is no data-sender-name attribute.
    sender: ['.poVWob', '.YTbUzc'],
    // The message text, when the row does not carry it in data-message-text.
    text: ['[jsname="dTKtvb"]', '.oIy2qc'],
    // Left out of the text: "Pin message" and reaction controls.
    drop: ['[aria-label*="reaction" i]', '[role="button"]'],
    // Rows that are not chat: "Messages won't be saved..." notices.
    ignore: ['[role="status"]'],
  };

  function senderOf(node) {
    const group = node.closest(selectors.group.join(','));
    if (!group) return '';
    const name = group.getAttribute('data-sender-name');
    return name ? name.trim() : textOf(pick(group, selectors.sender));
  }

  globalThis.meetdo.platforms.push({
    id: 'meet',
    label: 'Google Meet',
    selectors,
    matches: (url) => /^https:\/\/meet\.google\.com\/[a-z]{3,}-[a-z]{3,}-[a-z]{3,}/.test(url),
    findPanel: (doc) => pick(doc, selectors.panel),
    rows: (panel) => all(panel, selectors.row),
    readMessage(node) {
      if (has(node, selectors.ignore)) return null;
      const text =
        node.getAttribute('data-message-text') ||
        textOf(pick(node, selectors.text) ?? node, selectors.drop);
      if (!text) return null;
      return {
        id: node.getAttribute('data-message-id') || undefined,
        senderName: senderOf(node),
        text,
        sentAt: parseTime(node.closest('[data-timestamp]')?.getAttribute('data-timestamp')),
      };
    },
  });
})();
