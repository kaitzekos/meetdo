export const MAX_WORD_LENGTH = 40;

/**
 * A chat message that is only an option letter or number votes for that option:
 * "b", "B!", "  c ", "(2)". Returns the option index, or null for anything else.
 */
export function parseChatChoice(text: string, optionCount: number): number | null {
  const m = /^[\s\p{P}]*(?:([a-z])|(\d{1,2}))[\s\p{P}]*$/iu.exec(text);
  if (!m) return null;
  const index = m[1] ? m[1].toLowerCase().charCodeAt(0) - 97 : Number(m[2]) - 1;
  return index >= 0 && index < optionCount ? index : null;
}

/** Word cloud entry as shown, plus the case-insensitive key it is counted under. */
export function normalizeWord(raw: string): { key: string; display: string } | null {
  const display = raw
    .normalize('NFKC')
    .replace(/\s+/g, ' ')
    .replace(/^[\s\p{P}]+|[\s\p{P}]+$/gu, '')
    .slice(0, MAX_WORD_LENGTH)
    .trim();
  return display ? { key: display.toLocaleLowerCase(), display } : null;
}

/** Votes per option. Each entry is one device's chosen option indexes. */
export function tallyChoices(answers: number[][], optionCount: number): number[] {
  const counts = new Array<number>(optionCount).fill(0);
  for (const choices of answers) for (const i of new Set(choices)) if (i >= 0 && i < optionCount) counts[i]!++;
  return counts;
}

/** Words counted case-insensitively, shown as first written. Most frequent first. */
export function tallyWords(words: string[]): { word: string; count: number }[] {
  const byKey = new Map<string, { word: string; count: number }>();
  for (const raw of words) {
    const w = normalizeWord(raw);
    if (!w) continue;
    const entry = byKey.get(w.key);
    if (entry) entry.count++;
    else byKey.set(w.key, { word: w.display, count: 1 });
  }
  return [...byKey.values()].sort((a, b) => b.count - a.count || a.word.localeCompare(b.word));
}

/** Distribution over 1..scale (counts[0] is score 1) and the average, ignoring out-of-range scores. */
export function tallyRatings(ratings: number[], scale: number): { counts: number[]; average: number | null } {
  const counts = new Array<number>(scale).fill(0);
  let sum = 0;
  let n = 0;
  for (const r of ratings) {
    if (!Number.isInteger(r) || r < 1 || r > scale) continue;
    counts[r - 1]!++;
    sum += r;
    n++;
  }
  return { counts, average: n ? sum / n : null };
}
