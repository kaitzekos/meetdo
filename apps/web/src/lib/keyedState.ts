import { useCallback, useState } from 'react';

/**
 * State seeded from a prop that starts over whenever `key` changes (for example a fresh server snapshot),
 * while live updates can still change it in between. Resets during render, as React recommends.
 */
export function useKeyedState<T>(seed: T, key: unknown): [T, (next: T | ((prev: T) => T)) => void] {
  const [state, setState] = useState({ key, value: seed });
  let current = state;
  if (state.key !== key) {
    current = { key, value: seed };
    setState(current);
  }
  // Stable like React's own setter, so effects can list it without re-running on every render.
  const set = useCallback(
    (next: T | ((prev: T) => T)) =>
      setState((s) => ({ key: s.key, value: typeof next === 'function' ? (next as (p: T) => T)(s.value) : next })),
    [],
  );
  return [current.value, set];
}
