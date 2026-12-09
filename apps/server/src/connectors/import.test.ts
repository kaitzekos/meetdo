import { describe, expect, it } from 'vitest';
import { parseChatLog } from './import';

const base = new Date('2026-12-09T18:00:00');

describe('parseChatLog', () => {
  it('parses Zoom saved chat lines', () => {
    const msgs = parseChatLog(
      '18:02:11 From Jane Doe to Everyone: Byron Lazine\n18:02:15 From  Bob Ray : Eric Simon',
      base,
    );
    expect(msgs.map((m) => [m.senderName, m.text])).toEqual([
      ['Jane Doe', 'Byron Lazine'],
      ['Bob Ray', 'Eric Simon'],
    ]);
    expect(new Date(msgs[0]!.sentAt).getHours()).toBe(18);
  });
  it('parses the newer Zoom layout with the text on the next line', () => {
    const msgs = parseChatLog('18:02:11 From Jane Doe to Everyone:\n\tByron Lazine', base);
    expect(msgs).toHaveLength(1);
    expect(msgs[0]).toMatchObject({ senderName: 'Jane Doe', text: 'Byron Lazine' });
  });
  it('parses generic "Name: text" lines and gives stable ids for re-imports', () => {
    const a = parseChatLog('Jane: Byron\nJane: Byron', base);
    const b = parseChatLog('Jane: Byron\nJane: Byron', base);
    expect(a.map((m) => m.platformMessageId)).toEqual(b.map((m) => m.platformMessageId));
    expect(new Set(a.map((m) => m.platformMessageId)).size).toBe(2);
  });
});
