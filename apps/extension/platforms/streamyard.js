// StreamYard studio (streamyard.com), the comments/chat panel.
// StreamYard builds with CSS modules, so classes look like "Comment_root__a1b2c"; the readable part
// before the hash is stable enough to match with [class*=]. Best guess: verify in a live studio.
(() => {
  const { pick, all, has, textOf } = globalThis.meetdo.dom;

  const selectors = {
    // The list of comments (from every destination) and private chat.
    panel: [
      '[aria-label="Comments"]',
      '[class*="CommentList"]',
      '[class*="CommentsList"]',
      '[class*="ChatMessages"]',
    ],
    // One comment or chat message.
    row: ['[class*="Comment_root"]', '[class*="CommentItem"]', '[class*="ChatMessage_root"]'],
    // Display name of the commenter.
    sender: [
      '[class*="authorName"]',
      '[class*="AuthorName"]',
      '[class*="displayName"]',
      '[class*="name"]',
    ],
    // The comment text.
    text: [
      '[class*="commentText"]',
      '[class*="CommentText"]',
      '[class*="messageText"]',
      '[class*="message"]',
    ],
    // Left out of the text: destination badges.
    drop: ['[class*="badge"]', '[class*="Badge"]', '[class*="platform"]'],
    // Rows that are not chat: StreamYard notices.
    ignore: ['[class*="SystemMessage"]', '[class*="Notice"]'],
  };

  globalThis.meetdo.platforms.push({
    id: 'streamyard',
    label: 'StreamYard',
    selectors,
    matches: (url) => /^https:\/\/(www\.)?streamyard\.com\/[a-z0-9]{6,}/i.test(url),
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
