// Small DOM helpers shared by the platform files and the capture loop.
// Content scripts cannot be ES modules, so every content file is a plain script that adds
// itself to one shared object, globalThis.meetdo. Load order is set in manifest.json.
(() => {
  const ns = (globalThis.meetdo ??= { platforms: [] });
  if (ns.dom) return;

  /** First element inside root matching one of the selectors, tried in list order (most reliable first). */
  function pick(root, selectors) {
    for (const s of selectors) {
      const el = root.querySelector(s);
      if (el) return el;
    }
    return null;
  }

  /** Every element inside root matching any of the selectors, in document order, without nested duplicates. */
  function all(root, selectors) {
    const sel = selectors.join(',');
    return [...root.querySelectorAll(sel)].filter((el) => {
      const outer = el.parentElement?.closest(sel);
      return !outer || !root.contains(outer);
    });
  }

  /** True when el itself, or something inside it, matches any of the selectors. */
  function has(el, selectors) {
    if (!selectors.length) return false;
    const sel = selectors.join(',');
    return el.matches(sel) || Boolean(el.querySelector(sel));
  }

  /** Visible text of el: emoji images become their alt text, controls and the `drop` selectors are left out, whitespace collapsed. */
  function textOf(el, drop = []) {
    if (!el) return '';
    const copy = el.cloneNode(true);
    for (const img of copy.querySelectorAll('img[alt]'))
      img.replaceWith(copy.ownerDocument.createTextNode(img.getAttribute('alt')));
    for (const d of copy.querySelectorAll(['button', 'svg', 'style', 'script', ...drop].join(',')))
      d.remove();
    return copy.textContent.replace(/\s+/g, ' ').trim();
  }

  /** Epoch ms from an ISO date, an epoch in ms or seconds, or undefined. */
  function parseTime(value) {
    if (!value) return undefined;
    if (/^\d+$/.test(value)) {
      const n = Number(value);
      return n < 1e12 ? n * 1000 : n;
    }
    const t = Date.parse(value);
    return Number.isFinite(t) ? t : undefined;
  }

  ns.dom = { pick, all, has, textOf, parseTime };
})();
