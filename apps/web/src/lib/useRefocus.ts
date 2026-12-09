import { useCallback, useEffect, useRef } from 'react';

/** True when focus has dropped to the page, usually because the focused control was removed. */
export const fellToPage = () => !document.activeElement || document.activeElement === document.body;

/**
 * For controls that are swapped out when an action lands (Open becomes Pause, and so on).
 * Call `arm()` when the action starts. When `key` next changes and focus has fallen to the page,
 * focus moves to the first usable button inside `ref`, or to `ref` itself (give it tabIndex={-1}).
 */
export function useRefocus<T extends HTMLElement>(key: unknown) {
  const ref = useRef<T>(null);
  const armed = useRef(false);
  useEffect(() => {
    if (!armed.current) return;
    armed.current = false;
    if (!fellToPage()) return;
    const box = ref.current;
    (box?.querySelector<HTMLElement>('button:not([disabled])') ?? box)?.focus();
  }, [key]);
  const arm = useCallback(() => {
    armed.current = true;
  }, []);
  return { ref, arm };
}

/**
 * For lists whose items leave once acted on (approved, dismissed, counted).
 * Call `leave(id, index)` when the action starts. Once that id is gone and focus has fallen to the page,
 * focus moves to the item now in its place (marked `data-item`, with tabIndex={-1}),
 * or to the `data-fallback` element (the empty message) when the list is empty.
 */
export function useRefocusList<T extends HTMLElement>(ids: readonly string[]) {
  const ref = useRef<T>(null);
  const leaving = useRef<{ id: string; index: number } | null>(null);
  const key = ids.join(' ');
  useEffect(() => {
    const l = leaving.current;
    if (!l || key.split(' ').includes(l.id)) return;
    leaving.current = null;
    if (!fellToPage()) return;
    const items = ref.current?.querySelectorAll<HTMLElement>('[data-item]') ?? [];
    const target =
      items[Math.min(l.index, items.length - 1)] ??
      ref.current?.querySelector<HTMLElement>('[data-fallback]') ??
      ref.current;
    target?.focus();
  }, [key]);
  const leave = useCallback((id: string, index: number) => {
    leaving.current = { id, index };
  }, []);
  return { ref, leave };
}
