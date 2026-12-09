/** Pure name handling for nominations: no I/O, fully unit-tested. */

export interface KnownNominee {
  id: string;
  name: string;
  aliases: string[];
}

export type MatchResult =
  | { kind: 'match'; nomineeId: string; confidence: number; reason: string }
  | { kind: 'ambiguous'; candidateIds: string[]; confidence: number; reason: string }
  | { kind: 'new'; name: string; confidence: number; reason: string };

/** Auto-apply threshold: below this, a human reviews the match. */
export const AUTO_APPLY_CONFIDENCE = 0.85;

export function normalizeName(input: string): string {
  return input
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/['’`]/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}

const LEAD_IN =
  /^\s*(?:i\s+)?(?:nominate|nominating|nomination|nominee(?:\s+is)?|my\s+nominee(?:\s+is)?|my\s+vote(?:\s+is)?(?:\s+for)?|vote(?:\s+for)?|voting(?:\s+for)?|i\s+vote(?:\s+for)?|i\s+choose|my\s+pick(?:\s+is)?)\b\s*[:\-–—]?\s*/iu;

const CHATTER = new Set(
  `hi hello hey hiya yo thanks thank thx ty lol lmao haha yes no yeah yep nope ok okay great love awesome nice cool
  everyone everybody all guys folks this that is are was were so much good morning afternoon evening night wow agree
  same me too can you hear see audio mic sound please what who why how when where here there it its my your our we
  they he she i u im amazing congrats congratulations welcome bye test testing just do did not and or but if with
  from for to in on at by be been am have has had will would could should`
    .split(/\s+/)
    .filter(Boolean),
);

const EMOJI = /[\p{Extended_Pictographic}\p{Emoji_Presentation}\u{FE0F}\u{200D}]/gu;

/** Pull a likely person/name out of a chat message, or null when it is chatter. */
export function extractCandidate(text: string): string | null {
  if (/https?:\/\/|www\./i.test(text) || text.includes('?')) return null;
  let s = text.replace(EMOJI, ' ').replace(LEAD_IN, '');
  s = s.replace(/@/g, ' ').replace(/^[^\p{L}]+|[^\p{L}.]+$/gu, '').replace(/\.+$/, '').trim();
  s = s.replace(/\s+/g, ' ');
  if (!s) return null;
  const tokens = normalizeName(s).split(' ').filter(Boolean);
  if (tokens.length === 0 || tokens.length > 5) return null;
  if (tokens.some((t) => CHATTER.has(t) || /\d/.test(t))) return null;
  if (s.length > 60) return null;
  return s;
}

export function jaroWinkler(a: string, b: string): number {
  if (a === b) return 1;
  if (!a.length || !b.length) return 0;
  const range = Math.max(0, Math.floor(Math.max(a.length, b.length) / 2) - 1);
  const aM = new Array<boolean>(a.length).fill(false);
  const bM = new Array<boolean>(b.length).fill(false);
  let matches = 0;
  for (let i = 0; i < a.length; i++) {
    for (let j = Math.max(0, i - range); j < Math.min(b.length, i + range + 1); j++) {
      if (bM[j] || a[i] !== b[j]) continue;
      aM[i] = bM[j] = true;
      matches++;
      break;
    }
  }
  if (!matches) return 0;
  let t = 0;
  let k = 0;
  for (let i = 0; i < a.length; i++) {
    if (!aM[i]) continue;
    while (!bM[k]) k++;
    if (a[i] !== b[k]) t++;
    k++;
  }
  const jaro = (matches / a.length + matches / b.length + (matches - t / 2) / matches) / 3;
  let prefix = 0;
  while (prefix < 4 && a[prefix] === b[prefix]) prefix++;
  return jaro + prefix * 0.1 * (1 - jaro);
}

export function parseAliasList(input: string): { name: string; aliases: string[] }[] {
  return input
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const [name = '', rest = ''] = line.split('=');
      return {
        name: name.trim(),
        aliases: rest
          .split(',')
          .map((a) => a.trim())
          .filter(Boolean),
      };
    })
    .filter((e) => e.name.length > 0);
}

function displayName(candidate: string): string {
  const isOneCase = candidate === candidate.toLowerCase() || candidate === candidate.toUpperCase();
  if (!isOneCase) return candidate;
  return candidate
    .toLowerCase()
    .replace(/(^|[\s-])(\p{L})/gu, (_, sep: string, ch: string) => sep + ch.toUpperCase());
}

export function matchCandidate(candidate: string, known: KnownNominee[]): MatchResult {
  const n = normalizeName(candidate);
  const forms = known.map((k) => ({
    id: k.id,
    forms: [k.name, ...k.aliases].map(normalizeName).filter(Boolean),
  }));

  const exact = forms.find((f) => f.forms.includes(n));
  if (exact) return { kind: 'match', nomineeId: exact.id, confidence: 1, reason: 'exact name or alias' };

  const tokens = n.split(' ');
  if (tokens.length === 1) {
    const [token = ''] = tokens;
    const hits = forms.filter((f) =>
      f.forms.some((form) => form.split(' ').some((part) => part === token || (token.length >= 5 && jaroWinkler(part, token) >= 0.93))),
    );
    if (hits.length === 1 && hits[0])
      return { kind: 'match', nomineeId: hits[0].id, confidence: 0.88, reason: 'unique first or last name' };
    if (hits.length > 1)
      return {
        kind: 'ambiguous',
        candidateIds: hits.map((h) => h.id),
        confidence: 0.5,
        reason: `"${candidate}" matches ${hits.length} nominees`,
      };
  }

  // "Byron L": first name plus last initial. Counts when one nominee fits; never becomes a new name on its own.
  if (tokens.length === 2 && tokens[1]!.length === 1) {
    const [first, initial] = tokens as [string, string];
    const hits = forms.filter((f) =>
      f.forms.some((form) => {
        const parts = form.split(' ');
        return parts.length >= 2 && parts[0] === first && parts[parts.length - 1]!.startsWith(initial);
      }),
    );
    if (hits.length === 1 && hits[0])
      return { kind: 'match', nomineeId: hits[0].id, confidence: 0.88, reason: 'first name and last initial' };
    if (hits.length > 1)
      return { kind: 'ambiguous', candidateIds: hits.map((h) => h.id), confidence: 0.5, reason: `"${candidate}" matches ${hits.length} nominees` };
    return { kind: 'new', name: displayName(candidate), confidence: 0.6, reason: 'first name and initial only' };
  }

  const scored = forms
    .map((f) => ({ id: f.id, score: Math.max(...f.forms.map((form) => jaroWinkler(form, n))) }))
    .sort((x, y) => y.score - x.score);
  const [best, second] = scored;
  if (best && best.score >= 0.94 && (!second || best.score - second.score >= 0.03))
    return { kind: 'match', nomineeId: best.id, confidence: best.score, reason: 'close spelling' };
  if (best && best.score >= 0.88)
    return { kind: 'ambiguous', candidateIds: [best.id], confidence: 0.6, reason: 'similar to an existing nominee' };

  return {
    kind: 'new',
    name: displayName(candidate),
    confidence: tokens.length >= 2 ? 0.9 : 0.6,
    reason: tokens.length >= 2 ? 'new full name' : 'single unknown word',
  };
}
