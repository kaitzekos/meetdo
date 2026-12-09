// Zoom web client (app.zoom.us/wc/..., <sub>.zoom.us/wc/...), meeting and webinar chat.
// Zoom uses readable BEM class names (chat-item__sender) rather than hashed ones; the old and new
// chat UIs use different prefixes, so both are listed. Best guess: verify against a live meeting.
(() => {
  const { pick, all, has, textOf } = globalThis.meetdo.dom;

  const selectors = {
    // The scrolling list of chat messages in the chat panel.
    panel: [
      '#chat-list-content',
      '[aria-label="Chat Message List"]',
      '.chat-container__chat-list',
      '.chat-content__chat-list',
    ],
    // One message. Consecutive messages from one person repeat this block without a sender.
    row: ['[id^="chat-msg-id-"]', '.new-chat-item__container', '.chat-item__chat-info'],
    // Display name of the sender (not the "to Everyone" part).
    sender: ['.new-chat-item__author', '.chat-item__sender', '[class*="chat-item__sender"]'],
    // The message body.
    text: [
      '.new-chat-message__text-content',
      '.chat-message__text-content',
      '[class*="chat-message__text"]',
    ],
    // Left out of the text: reaction counts, "Edited" labels, the receiver ("to Everyone").
    drop: ['[class*="reaction"]', '[class*="edited"]', '[class*="chat-item__receiver"]'],
    // Rows that are not chat: "X joined", "Chat is disabled" and other system notices.
    ignore: ['[class*="system"]', '[class*="chat-item__tips"]'],
  };

  globalThis.meetdo.platforms.push({
    id: 'zoom',
    label: 'Zoom (web client)',
    selectors,
    matches: (url) =>
      /^https:\/\/([\w-]+\.)?zoom\.us\/wc\//.test(url) || /^https:\/\/app\.zoom\.us\//.test(url),
    findPanel: (doc) => pick(doc, selectors.panel),
    rows: (panel) => all(panel, selectors.row),
    readMessage(node) {
      if (has(node, selectors.ignore)) return null;
      const text = textOf(pick(node, selectors.text), selectors.drop);
      if (!text) return null;
      const id = node.id?.startsWith('chat-msg-id-')
        ? node.id.slice('chat-msg-id-'.length)
        : undefined;
      // An empty sender means "same as the row above"; the capture loop fills it in.
      return { id, senderName: textOf(pick(node, selectors.sender), selectors.drop), text };
    },
  });
})();
