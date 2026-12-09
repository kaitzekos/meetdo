// Restream Studio (studio.restream.io) and Restream Chat (chat.restream.io).
// Prefer meetdo's Restream API connector when you can; this is the fallback.
// data-testid attributes come first where they exist, then readable class fragments.
// Best guess: verify in a live studio.
(() => {
  const { pick, all, has, textOf } = globalThis.meetdo.dom;

  const selectors = {
    // The scrolling chat list.
    panel: [
      '[data-testid="chat-messages"]',
      '[data-testid="chat-list"]',
      '[class*="ChatMessages"]',
      '[class*="MessagesList"]',
    ],
    // One chat message.
    row: ['[data-testid="chat-message"]', '[class*="ChatMessage_root"]', '[class*="MessageItem"]'],
    // Display name of the sender.
    sender: [
      '[data-testid="chat-message-author"]',
      '[class*="author"]',
      '[class*="Author"]',
      '[class*="username"]',
    ],
    // The message text.
    text: [
      '[data-testid="chat-message-text"]',
      '[class*="messageText"]',
      '[class*="MessageText"]',
      '[class*="text"]',
    ],
    // Left out of the text: source platform icons and badges.
    drop: ['[class*="badge"]', '[class*="Badge"]', '[class*="platform"]'],
    // Rows that are not chat: "X connected" and other notices.
    ignore: ['[data-testid*="system"]', '[class*="SystemMessage"]'],
  };

  globalThis.meetdo.platforms.push({
    id: 'restream',
    label: 'Restream',
    selectors,
    matches: (url) => /^https:\/\/(studio|chat)\.restream\.io\//.test(url),
    findPanel: (doc) => pick(doc, selectors.panel),
    rows: (panel) => all(panel, selectors.row),
    readMessage(node) {
      if (has(node, selectors.ignore)) return null;
      const text = textOf(pick(node, selectors.text), selectors.drop);
      if (!text) return null;
      return { senderName: textOf(pick(node, selectors.sender), selectors.drop), text };
    },
  });
})();
