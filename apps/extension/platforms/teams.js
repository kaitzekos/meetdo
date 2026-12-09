// Microsoft Teams on the web (teams.microsoft.com, teams.cloud.microsoft, teams.live.com), meeting chat.
// Teams tags its UI with data-tid attributes for its own tests; they change far less often than
// its generated class names. Best guess: verify against a live meeting.
(() => {
  const { pick, all, has, textOf, parseTime } = globalThis.meetdo.dom;

  const selectors = {
    // The scrolling list of messages in the meeting chat pane.
    panel: [
      '[data-tid="message-pane-list-viewport"]',
      '[data-tid="chat-pane-list"]',
      '[data-tid="message-pane-list-runway"]',
    ],
    // One item in the list (message or control message), or just the message if items are not tagged.
    // Follow-up messages in a group have no author element.
    row: ['[data-tid="chat-pane-item"]', '[data-tid="chat-pane-message"]'],
    // Display name of the author.
    sender: ['[data-tid="message-author-name"]'],
    // The message body; its id is "content-<message id>".
    text: ['[id^="content-"]', '[data-tid="message-body-content"]', '[data-tid="message-body"]'],
    // Send time, an ISO date in the datetime attribute.
    time: ['time[datetime]'],
    // Left out of the text: reaction pills, "Edited", quoted replies.
    drop: [
      '[data-tid*="reaction"]',
      '[data-tid="edited-indicator"]',
      '[data-tid="quoted-reply-card"]',
    ],
    // Rows that are not chat: "X joined", "Recording started" and other control messages.
    ignore: ['[data-tid="control-message-renderer"]', '[data-tid*="system-message"]'],
  };

  globalThis.meetdo.platforms.push({
    id: 'teams',
    label: 'Microsoft Teams',
    selectors,
    matches: (url) => /^https:\/\/teams\.(microsoft\.com|live\.com|cloud\.microsoft)\//.test(url),
    findPanel: (doc) => pick(doc, selectors.panel),
    rows: (panel) => all(panel, selectors.row),
    readMessage(node) {
      if (has(node, selectors.ignore)) return null;
      const body = pick(node, selectors.text);
      const text = textOf(body, selectors.drop);
      if (!text) return null;
      const withId = node.matches('[data-mid]') ? node : node.querySelector('[data-mid]');
      const id =
        withId?.getAttribute('data-mid') ||
        (body.id.startsWith('content-') ? body.id.slice('content-'.length) : undefined);
      return {
        id,
        senderName: textOf(pick(node, selectors.sender)),
        text,
        sentAt: parseTime(pick(node, selectors.time)?.getAttribute('datetime')),
      };
    },
  });
})();
