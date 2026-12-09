import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * A polite live region that is always on the page, plus `say` to change its text.
 * Screen readers often skip regions that mount already filled, so render `region` once per panel and keep it there.
 * Saying the same text twice still reads it again.
 */
export function useAnnouncer() {
  const [text, setText] = useState('');
  const say = useCallback(
    (next: string) => setText((prev) => (prev === next ? `${next}\u00a0` : next)),
    [],
  );
  const region = (
    <p className="sr-only" aria-live="polite" aria-atomic="true">
      {text}
    </p>
  );
  return { region, say };
}

/**
 * Says `summary` at most once per `everyMs`, and only when it changed since it was last said.
 * For counts that move often, so a busy room is summed up instead of read out item by item.
 */
export function useThrottledSummary(
  summary: string,
  say: (text: string) => void,
  everyMs = 12_000,
) {
  const said = useRef(summary);
  const last = useRef(0);
  useEffect(() => {
    if (summary === said.current) return;
    const speak = () => {
      said.current = summary;
      last.current = Date.now();
      say(summary);
    };
    const wait = last.current + everyMs - Date.now();
    if (wait <= 0) return speak();
    const t = setTimeout(speak, wait);
    return () => clearTimeout(t);
  }, [summary, say, everyMs]);
}
