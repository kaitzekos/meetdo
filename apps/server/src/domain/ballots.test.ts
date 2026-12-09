import { describe, expect, it } from 'vitest';
import { tallyBallots } from './ballots';

const s = (senderKey: string, nomineeId: string | null, sentAt: number, status = 'valid') => ({
  senderKey,
  nomineeId,
  sentAt,
  status,
});

describe('tallyBallots', () => {
  it('counts one nomination per participant, using their latest valid one', () => {
    const r = tallyBallots([s('a', 'byron', 1), s('a', 'eric', 2), s('b', 'byron', 3)]);
    expect(r.counts.get('eric')).toBe(1);
    expect(r.counts.get('byron')).toBe(1);
    expect(r.uniqueParticipants).toBe(2);
    expect(r.validNominations).toBe(2);
  });
  it('counts repeats of the same nominee once', () => {
    const r = tallyBallots([s('a', 'byron', 1), s('a', 'byron', 2), s('a', 'byron', 3)]);
    expect(r.counts.get('byron')).toBe(1);
  });
  it('ignores non-valid submissions when choosing the latest', () => {
    const r = tallyBallots([s('a', 'byron', 1), s('a', null, 2, 'ignored'), s('a', 'eric', 3, 'ambiguous')]);
    expect(r.counts.get('byron')).toBe(1);
    expect(r.counts.get('eric')).toBeUndefined();
    expect(r.uniqueParticipants).toBe(1);
  });
});
