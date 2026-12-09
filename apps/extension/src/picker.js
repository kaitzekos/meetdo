// "Pick the chat panel": outline the element under the pointer, Arrow Up widens to its parent,
// click chooses it, Esc cancels.
(() => {
  const ns = (globalThis.meetdo ??= { platforms: [] });
  if (ns.pickElement) return;

  ns.pickElement = (onPick) => {
    const box = document.createElement('div');
    box.style.cssText =
      'position:fixed;z-index:2147483647;pointer-events:none;outline:3px solid #ff48b0;background:rgba(255,72,176,.12);transition:none;';
    const tip = document.createElement('div');
    tip.textContent =
      'meetdo: click the list of chat messages. Arrow Up selects a larger area, Esc cancels.';
    tip.setAttribute('role', 'status');
    tip.style.cssText =
      'position:fixed;z-index:2147483647;top:12px;left:50%;transform:translateX(-50%);padding:8px 12px;background:#fdfcf7;color:#1b1b24;border:2px solid #1b1b24;font:600 14px/1.3 system-ui,sans-serif;pointer-events:none;';
    document.documentElement.append(box, tip);
    let current = null;

    const show = (el) => {
      if (!el || el === box || el === tip) return;
      current = el;
      const r = el.getBoundingClientRect();
      Object.assign(box.style, {
        top: `${r.top}px`,
        left: `${r.left}px`,
        width: `${r.width}px`,
        height: `${r.height}px`,
      });
    };
    const move = (e) => show(document.elementFromPoint(e.clientX, e.clientY));
    const done = () => {
      box.remove();
      tip.remove();
      removeEventListener('mousemove', move, true);
      removeEventListener('click', click, true);
      removeEventListener('keydown', key, true);
    };
    const click = (e) => {
      e.preventDefault();
      e.stopPropagation();
      done();
      if (current) onPick(current);
    };
    const key = (e) => {
      if (
        e.key === 'ArrowUp' &&
        current?.parentElement &&
        current.parentElement !== document.documentElement
      ) {
        e.preventDefault();
        show(current.parentElement);
      } else if (e.key === 'Escape') {
        e.preventDefault();
        done();
      }
    };
    addEventListener('mousemove', move, true);
    addEventListener('click', click, true);
    addEventListener('keydown', key, true);
  };
})();
