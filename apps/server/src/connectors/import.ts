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

  const zoom = /^(\d{1,2}:\d{2}(?::\d{2})?)\s+From\s+(.+?)(?:\s+to\s+(.+?))?\s*:\s*(.*)$/i;
  const generic = /^(?:\[?(\d{1,2}:\d{2}(?::\d{2})?)\]?\s+)?([^:]{1,80}?):\s+(.+)$/;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!.trim();
    if (!line) continue;
    const z = zoom.exec(line);
    if (z) {
      let text = z[4] ?? '';
      // Newer Zoom files put the message on the following indented line(s).
      while (!text && i + 1 < lines.length && /^\s+\S/.test(lines[i + 1]!)) text = lines[++i]!.trim();
      push(z[1]!, z[2]!, text, i);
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
