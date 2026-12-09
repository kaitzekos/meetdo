import type { NormalizedChatMessage } from '@meetdo/shared';
import { sha256 } from '../lib/crypto';

/**
 * Parses pasted or saved chat logs:
 *  - Zoom: "10:02:11 From Jane Doe to Everyone: Byron Lazine" (also "From Jane Doe : text",
 *    and the newer layout where the text is on the next indented line)
 *  - Generic: "Jane Doe: Byron Lazine" or "[10:02] Jane Doe: Byron Lazine"
 *  - Bare lines (one nomination per line, no sender) as anonymous lines.
 */
export function parseChatLog(input: string, baseDate: Date): NormalizedChatMessage[] {
  const lines = input.replace(/\r/g, '').split('\n');
  const out: NormalizedChatMessage[] = [];
  const seen = new Map<string, number>();
  const day = new Date(baseDate);
  day.setHours(0, 0, 0, 0);

  const push = (time: string | null, senderName: string, text: string, index: number) => {
    const clean = text.trim();
    if (!clean) return;
    let sentAt = baseDate.getTime() + index;
    if (time) {
      const [h = 0, m = 0, s = 0] = time.split(':').map(Number);
      sentAt = day.getTime() + ((h * 60 + m) * 60 + s) * 1000 + (index % 1000);
    }
    const key = `${time ?? ''}|${senderName}|${clean}`;
    const n = (seen.get(key) ?? 0) + 1;
    seen.set(key, n);
    out.push({
      connector: 'import',
      platformMessageId: sha256(`${key}|${n}`).slice(0, 32),
      senderName: senderName.trim() || 'Anonymous',
      text: clean.slice(0, 2000),
      sentAt,
    });
  };

  // Zoom: "10:01:23 From Jane Doe to Everyone: text". Only the prefix is a regex; the rest is split by hand,
  // because a single regex with lazy groups backtracks for minutes on a long crafted line.
  const zoomPrefix = /^(\d{1,2}:\d{2}(?::\d{2})?)\s+From\s+/i;
  const generic = /^(?:\[?(\d{1,2}:\d{2}(?::\d{2})?)\]?\s+)?([^:]{1,80}?):\s+(.+)$/;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!.trim();
    if (!line) continue;
    const z = zoomPrefix.exec(line);
    const rest = z ? line.slice(z[0].length) : '';
    const colon = rest.indexOf(':');
    const head = colon > 0 ? rest.slice(0, colon) : '';
    const to = head.search(/\sto\s/i);
    const sender = (to >= 0 ? head.slice(0, to) : head).trim();
    if (z && sender) {
      let text = rest.slice(colon + 1).trim();
      // Newer Zoom files put the message on the following indented line(s).
      while (!text && i + 1 < lines.length && /^\s+\S/.test(lines[i + 1]!)) text = lines[++i]!.trim();
      push(z[1]!, sender, text, i);
      continue;
    }
    const g = generic.exec(line);
    if (g) {
      push(g[1] ?? null, g[2]!, g[3]!, i);
      continue;
    }
    push(null, `Line ${i + 1}`, line, i);
  }
  return out;
}
