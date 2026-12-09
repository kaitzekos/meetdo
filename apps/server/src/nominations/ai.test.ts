import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { NormalizedChatMessage } from '@meetdo/shared';
import { createEvent } from '../events/service';
import { ingestMessages } from '../ingest/service';
import { testContext } from '../test/helpers';
import { registerNominationsRouter } from './router';
import { applyAiDecisions, createRound, mergeNominees, releasePendingToRules, setAiQueue, setRoundState, snapshot, type AiQueue } from './service';

beforeAll(() => registerNominationsRouter());
afterEach(() => setAiQueue(null));

function setup() {
  const queued: Parameters<AiQueue['enqueue']>[0][] = [];
  setAiQueue({ enqueue: (item) => queued.push(item) });
  const t = testContext();
  const event = createEvent(t.ctx, 'Awards night');
  const round = createRound(t.ctx, event.id, 'Best agent', 'Byron Lazine\nByron Smith\nEric Simon');
  setRoundState(t.ctx, round.id, 'open');
  let n = 0;
  const send = (senderName: string, text: string) => {
    const m: NormalizedChatMessage = { connector: 'zoom-webhook', platformMessageId: `m${++n}`, senderName, text, sentAt: t.advance(1000) };
    ingestMessages(t.ctx, event.id, [m]);
  };
  const idFor = (text: string) => queued.find((q) => q.text === text)!.submissionId;
  const nominee = (name: string) => snapshot(t.ctx, round.id).leaderboard.find((r) => r.name === name);
  return { ...t, round, queued, send, idFor, nominee };
}

describe('AI matching path', () => {
  it('queues only what the rules cannot settle, and never links or bare emoji', () => {
    const { send, queued } = setup();
    send('Ann', 'Byron Lazine');
    send('Bo', 'Byron');
    send('Cy', '👏👏');
    send('Dan', 'vote here https://example.com');
    send('Eve', 'Priya Natarajan for sure');
    expect(queued.map((q) => q.text)).toEqual(['Byron', 'Priya Natarajan for sure']);
    expect(queued[1]!.candidate).toBeNull();
  });

  it('applies confident decisions and sends unsure ones to review', () => {
    const { ctx, round, send, idFor, nominee } = setup();
    send('Ann', 'Byron');
    send('Bo', 'the guy from the broke agent podcast');
    send('Cy', 'Priya Natarajan for sure');
    send('Di', 'happy friday everyone');
    const eric = nominee('Eric Simon')!.nomineeId;
    applyAiDecisions(ctx, round.id, [
      { submissionId: idFor('Byron'), isNomination: true, nomineeId: null, name: null, confidence: 0.4, reason: 'two Byrons' },
      { submissionId: idFor('the guy from the broke agent podcast'), isNomination: true, nomineeId: eric, name: null, confidence: 0.92, reason: 'podcast host' },
      { submissionId: idFor('Priya Natarajan for sure'), isNomination: true, nomineeId: null, name: 'Priya Natarajan', confidence: 0.95, reason: 'new person' },
      { submissionId: idFor('happy friday everyone'), isNomination: false, nomineeId: null, name: null, confidence: 0.99, reason: 'greeting' },
    ]);
    const snap = snapshot(ctx, round.id);
    expect(nominee('Eric Simon')!.count).toBe(1);
    expect(nominee('Priya Natarajan')!.count).toBe(1);
    expect(snap.review.map((r) => r.text)).toEqual(['Byron']);
    expect(snap.stats.validNominations).toBe(2);
  });

  it('never trusts a nominee id from another round and creates one person once per batch', () => {
    const { ctx, round, send, idFor, nominee } = setup();
    send('Ann', 'Priya N.');
    send('Bo', 'priya natarajan!!');
    applyAiDecisions(ctx, round.id, [
      { submissionId: idFor('Priya N.'), isNomination: true, nomineeId: 'not-a-real-id', name: 'Priya Natarajan', confidence: 0.9, reason: 'x' },
      { submissionId: idFor('priya natarajan!!'), isNomination: true, nomineeId: null, name: 'Priya Natarajan', confidence: 0.9, reason: 'y' },
    ]);
    expect(snapshot(ctx, round.id).leaderboard.filter((r) => r.name === 'Priya Natarajan')).toHaveLength(1);
    expect(nominee('Priya Natarajan')!.count).toBe(2);
  });

  it('falls back to the review queue when the AI call fails', () => {
    const { ctx, round, send, idFor } = setup();
    send('Ann', 'Byron');
    releasePendingToRules(ctx, round.id, [idFor('Byron')], 'AI unavailable');
    expect(snapshot(ctx, round.id).review).toHaveLength(1);
    // A late AI answer for an item already released is ignored.
    applyAiDecisions(ctx, round.id, [{ submissionId: idFor('Byron'), isNomination: true, nomineeId: null, name: 'Byron Lazine', confidence: 0.99, reason: 'late' }]);
    expect(snapshot(ctx, round.id).review).toHaveLength(1);
  });
});

describe('AI answers that arrive late', () => {
  it('changes nothing once the round is locked', () => {
    const { ctx, round, send, idFor, nominee } = setup();
    send('Eve', 'Priya Natarajan for sure');
    const sid = idFor('Priya Natarajan for sure');
    setRoundState(ctx, round.id, 'locked');
    const byron = snapshot(ctx, round.id).leaderboard.find((r) => r.name === 'Byron Lazine')!;
    applyAiDecisions(ctx, round.id, [{ submissionId: sid, isNomination: true, nomineeId: byron.nomineeId, name: null, confidence: 0.97, reason: '' }]);
    expect(nominee('Byron Lazine')?.count).toBe(0);
    expect(snapshot(ctx, round.id).stats.validNominations).toBe(0);
  });

  it('follows a nominee that was merged away while the AI was thinking', () => {
    const { ctx, round, send, idFor, nominee } = setup();
    send('Bo', 'that guy from the Tuesday podcast');
    const board = snapshot(ctx, round.id).leaderboard;
    const smith = board.find((r) => r.name === 'Byron Smith')!;
    const eric = board.find((r) => r.name === 'Eric Simon')!;
    mergeNominees(ctx, round.id, smith.nomineeId, eric.nomineeId);
    applyAiDecisions(ctx, round.id, [{ submissionId: idFor('that guy from the Tuesday podcast'), isNomination: true, nomineeId: smith.nomineeId, name: null, confidence: 0.97, reason: '' }]);
    expect(nominee('Eric Simon')?.count).toBe(1);
  });
});
