// Fallback for any page: the operator clicks "Pick the chat panel" and points at the message list.
// Each child row of that element is one message; its first bold or name-like element is the
// sender and the rest of the row is the text. Rows without a name-like element continue the
// previous sender's run.
(() => {
  const { textOf } = globalThis.meetdo.dom;

  const selectors = {
    // Elements that usually hold a display name, in the order they are tried.
    sender: [
      '[data-sender-name]',
      '[class*="author" i]',
      '[class*="sender" i]',
      '[class*="name" i]',
      'strong',
      'b',
      'h1, h2, h3, h4, h5, h6',
    ],
    // Left out of the text along with the sender: timestamps and avatars.
    drop: ['time', '[class*="time" i]', '[class*="avatar" i]'],
  };
  const clock = /^\s*\d{1,2}[:.]\d{2}(\s?[ap]\.?m\.?)?\s*/i;

  function senderElement(row) {
    for (const s of selectors.sender) {
      const el = row.querySelector(s);
      if (el && textOf(el, selectors.drop)) return el;
    }
    // A bold-looking element without the markup, when computed styles are available (in a browser).
    if (typeof getComputedStyle !== 'function') return null;
    for (const el of [...row.querySelectorAll('span, div, a')].slice(0, 30)) {
      if (
        !el.children.length &&
        el.textContent.trim() &&
        Number(getComputedStyle(el).fontWeight) >= 600
      )
        return el;
    }
    return null;
  }

  globalThis.meetdo.platforms.push({
    id: 'generic',
    label: 'Picked chat panel',
    selectors,
    matches: () => false,
    findPanel: () => null,
    rows(panel) {
      // Skip wrappers with a single child so a click near the list still finds the rows.
      let list = panel;
      while (list.children.length === 1) list = list.children[0];
      return [...list.children];
    },
    readMessage(node) {
      const nameEl = senderElement(node);
      const senderName = nameEl
        ? textOf(nameEl, selectors.drop).replace(clock, '').replace(/:\s*$/, '')
        : '';
      const copy = node.cloneNode(true);
      if (nameEl) {
        const path = [];
        for (let el = nameEl; el !== node; el = el.parentElement)
          path.unshift([...el.parentElement.children].indexOf(el));
        path.reduce((el, i) => el.children[i], copy).remove();
      }
      const text = textOf(copy, selectors.drop).replace(clock, '');
      return text ? { senderName, text } : null;
    },
  });
})();
