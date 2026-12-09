// Skool (www.skool.com), live and chat panels.
// Skool's classes come from styled-components and look like "styled__ChatMessageWrapper-sc-1x2y3z";
// the readable part before "-sc-" survives rebuilds, so selectors match on it with [class*=].
// Profile links (/@handle) are the most stable marker of a sender. Best guess: verify on a live page.
// Skool's terms prohibit scraping: only use this with permission from the community owner.
(() => {
  const { pick, all, has, textOf, parseTime } = globalThis.meetdo.dom;

  const selectors = {
    // The scrolling list of chat messages.
    panel: [
      '[class*="ChatMessages"]',
      '[class*="MessagesList"]',
      '[class*="MessageList"]',
      '[class*="ChatList"]',
    ],
    // One message.
    row: ['[class*="ChatMessageWrapper"]', '[class*="MessageWrapper"]', '[class*="ChatMessage-"]'],
    // Display name: a dedicated name element, else the text of the profile link.
    sender: [
      '[class*="UserName"]',
      '[class*="AuthorName"]',
      '[class*="Username"]',
      'a[href^="/@"]',
    ],
    // The message body.
    text: ['[class*="MessageContent"]', '[class*="MessageText"]', '[class*="MessageBody"]'],
    // Send time, when Skool renders a machine-readable one.
    time: ['time[datetime]'],
    // Left out of the text: reaction and like counters.
    drop: ['[class*="Reaction"]', '[class*="Like"]'],
    // Rows that are not chat: "X joined the live" notices.
    ignore: ['[class*="SystemMessage"]', '[class*="JoinMessage"]'],
  };

  globalThis.meetdo.platforms.push({
    id: 'skool',
    label: 'Skool',
    selectors,
    matches: (url) => /^https:\/\/(www\.)?skool\.com\//.test(url),
    findPanel: (doc) => pick(doc, selectors.panel),
    rows: (panel) => all(panel, selectors.row),
    readMessage(node) {
      if (has(node, selectors.ignore)) return null;
      const text = textOf(pick(node, selectors.text), selectors.drop);
      if (!text) return null;
      return {
        senderName: textOf(pick(node, selectors.sender)),
        text,
        sentAt: parseTime(pick(node, selectors.time)?.getAttribute('datetime')),
      };
    },
  });
})();
