import { beforeAll, describe, expect, it, vi } from 'vitest';
import type { NormalizedChatMessage } from '@meetdo/shared';
import { createEvent, deleteEvent, getEvent, readActiveItem, setActiveItem } from '../events/service';
import { ingestMessages } from '../ingest/service';
import { testContext } from '../test/helpers';
import { submissions } from '../db/schema';
import { registerNominationsRouter } from './router';
import {
  auditCsv,
  createRound,
  deleteRound,
  getRound,
  mergeNominees,
  removeSubmission,
  resolveSubmission,
  resultsCsv,
  setRoundState,
  snapshot,
} from './service';

beforeAll(() => registerNominationsRouter());

function setup(aliases = '') {
  const t = testContext();
  const event = createEvent(t.ctx, 'Awards night');
  const round = createRound(t.ctx, event.id, 'Best agent', aliases);
  setRoundState(t.ctx, round.id, 'open');
  let n = 0;
  const say = (senderName: string, text: string, extra: Partial<NormalizedChatMessage> = {}): NormalizedChatMessage => ({
    connector: 'zoom-webhook',
    platformMessageId: `m${++n}`,
    senderName,
    text,
    sentAt: t.advance(1000),
    ...extra,
  });
  return { ...t, event, round, say };
}

describe('nominations from chat', () => {
  it("handles the brief's example: Byron Lazine 3, Eric Simon 3", () => {
    const { ctx, event, round, say } = setup('Eric Simon = The Broke Agent');
    ingestMessages(ctx, event.id, [
      say('Ann', 'Byron Lazine'),
      say('Bo', 'Byron'),
      say('Cy', 'byron lazine'),
      say('Di', 'Eric Simon'),
      say('Ed', 'The Broke Agent'),
      say('Fay', 'Eric Simon'),
    ]);
    const snap = snapshot(ctx, round.id);
    expect(snap.leaderboard.map((r) => [r.name, r.count])).toEqual([
      ['Byron Lazine', 3],
      ['Eric Simon', 3],
    ]);
    expect(snap.stats).toMatchObject({ rawSubmissions: 6, uniqueParticipants: 6, validNominations: 6, pendingReview: 0 });
  });

  it('counts repeats once and uses the latest change of mind', () => {
    const { ctx, event, round, say } = setup('Byron Lazine\nEric Simon');
    ingestMessages(ctx, event.id, [say('Ann', 'Byron Lazine'), say('Ann', 'Byron Lazine'), say('Ann', 'Eric Simon')]);
    const snap = snapshot(ctx, round.id);
    expect(snap.leaderboard.find((r) => r.name === 'Eric Simon')?.count).toBe(1);
    expect(snap.leaderboard.find((r) => r.name === 'Byron Lazine')?.count).toBe(0);
    expect(snap.stats.rawSubmissions).toBe(3);
    expect(snap.stats.validNominations).toBe(1);
  });

  it('never double-counts replayed messages after a reconnect', () => {
    const { ctx, event, round, say } = setup();
    const batch = [say('Ann', 'Byron Lazine'), say('Bo', 'Eric Simon')];
    expect(ingestMessages(ctx, event.id, batch)).toEqual({ accepted: 2, duplicates: 0 });
    expect(ingestMessages(ctx, event.id, batch)).toEqual({ accepted: 0, duplicates: 2 });
    expect(snapshot(ctx, round.id).stats.rawSubmissions).toBe(2);
  });

  it('ignores chatter and messages when no round is open', () => {
    const { ctx, event, round, say } = setup('Byron Lazine');
    ingestMessages(ctx, event.id, [say('Ann', 'hello everyone 👋'), say('Bo', '🔥🔥')]);
    setRoundState(ctx, round.id, 'paused');
    ingestMessages(ctx, event.id, [say('Cy', 'Byron Lazine')]);
    const snap = snapshot(ctx, round.id);
    expect(snap.stats.validNominations).toBe(0);
    expect(snap.stats.rawSubmissions).toBe(2);
  });

  it('sends a first name shared by two nominees to review, and learns from the decision', () => {
    const { ctx, event, round, say } = setup('Byron Lazine\nByron Smith');
    ingestMessages(ctx, event.id, [say('Ann', 'Byron')]);
    let snap = snapshot(ctx, round.id);
    expect(snap.review).toHaveLength(1);
    const lazine = snap.leaderboard.find((r) => r.name === 'Byron Lazine')!;
    resolveSubmission(ctx, snap.review[0]!.submissionId, { nomineeId: lazine.nomineeId });
    snap = snapshot(ctx, round.id);
    expect(snap.review).toHaveLength(0);
    expect(snap.leaderboard[0]).toMatchObject({ name: 'Byron Lazine', count: 1 });
  });

  it('merges duplicates and remembers the merged name', () => {
    const { ctx, event, round, say } = setup();
    ingestMessages(ctx, event.id, [say('Ann', 'Eric Simon'), say('Bo', 'The Broke Agent')]);
    let snap = snapshot(ctx, round.id);
    const eric = snap.leaderboard.find((r) => r.name === 'Eric Simon')!;
    const other = snap.leaderboard.find((r) => r.name !== 'Eric Simon')!;
    mergeNominees(ctx, round.id, other.nomineeId, eric.nomineeId);
    ingestMessages(ctx, event.id, [say('Cy', 'the broke agent')]);
    snap = snapshot(ctx, round.id);
    expect(snap.leaderboard).toEqual([expect.objectContaining({ name: 'Eric Simon', count: 3 })]);
  });

  it('removes invalid submissions and locks results', () => {
    const { ctx, event, round, say } = setup('Byron Lazine');
    ingestMessages(ctx, event.id, [say('Ann', 'Byron Lazine')]);
    const [sub] = snapshot(ctx, round.id).review.concat();
    expect(sub).toBeUndefined();
    setRoundState(ctx, round.id, 'locked');
    expect(() => setRoundState(ctx, round.id, 'open')).toThrow(/locked/);
    expect(resultsCsv(ctx, round.id)).toContain('"Byron Lazine","1"');
    expect(auditCsv(ctx, round.id)).toContain('"Ann"');
    expect(() => deleteRound(ctx, round.id, 'operator')).toThrow(/locked/);
    deleteRound(ctx, round.id, 'admin');
    expect(getRound(ctx, round.id)).toBeUndefined();
  });

  it('flags weak identity when deduping relies on display names', () => {
    const { ctx, event, round, say } = setup('Byron Lazine');
    ingestMessages(ctx, event.id, [say('Ann', 'Byron Lazine', { senderEmail: 'ann@example.com' })]);
    expect(snapshot(ctx, round.id).stats.weakIdentity).toBe(false);
    ingestMessages(ctx, event.id, [say('Bo', 'Byron Lazine')]);
    expect(snapshot(ctx, round.id).stats.weakIdentity).toBe(true);
  });

  it('treats audience-page device ids as weak identity', () => {
    const { ctx, event, round, say } = setup('Byron Lazine');
    ingestMessages(ctx, event.id, [say('Cy', 'Byron Lazine', { connector: 'meetdo', senderId: 'device-123456' })]);
    expect(snapshot(ctx, round.id).stats.weakIdentity).toBe(true);
  });

  it('lets an operator remove a submission', () => {
    const { ctx, event, round, say } = setup('Byron Lazine');
    ingestMessages(ctx, event.id, [say('Ann', 'Byron Lazine')]);
    const log = snapshot(ctx, round.id);
    expect(log.stats.validNominations).toBe(1);
    const id = ctx.db.select({ id: submissions.id }).from(submissions).get()!.id;
    removeSubmission(ctx, id);
    expect(snapshot(ctx, round.id).stats.validNominations).toBe(0);
  });
});

describe('round lifecycle edge cases', () => {
  it('puts a round on the presenter screen when it opens or resumes, not when it pauses', () => {
    const { ctx, event, round } = setup();
    const onScreen = () => readActiveItem(getEvent(ctx, event.id)!);
    expect(onScreen()).toEqual({ module: 'nominations', id: round.id });
    setActiveItem(ctx, event.id, { module: 'qa', id: 'top' });
    setRoundState(ctx, round.id, 'paused');
    expect(onScreen()).toEqual({ module: 'qa', id: 'top' });
    setRoundState(ctx, round.id, 'open');
    expect(onScreen()).toEqual({ module: 'nominations', id: round.id });
  });

  it('does not crash when a round is deleted while a live update is pending', () => {
    vi.useFakeTimers();
    try {
      const { ctx, event, round, say } = setup('Byron Lazine');
      ingestMessages(ctx, event.id, [say('Ann', 'Byron Lazine')]);
      deleteRound(ctx, round.id, 'admin');
      const r2 = createRound(ctx, event.id, 'Second', 'Eric Simon');
      setRoundState(ctx, r2.id, 'open');
      ingestMessages(ctx, event.id, [say('Bo', 'Eric Simon')]);
      deleteEvent(ctx, event.id);
      expect(() => vi.runAllTimers()).not.toThrow();
    } finally {
      vi.useRealTimers();
    }
  });

  it('ignores chat sent while the round was closed, even if it arrives after a reopen', () => {
    const { ctx, event, round, say, advance, at } = setup('Byron Lazine\nEric Simon');
    ingestMessages(ctx, event.id, [say('Ann', 'Byron Lazine')]);
    setRoundState(ctx, round.id, 'closed');
    advance(60_000);
    const sentWhileClosed = at();
    advance(60_000);
    setRoundState(ctx, round.id, 'open');
    ingestMessages(ctx, event.id, [say('Bo', 'Eric Simon', { sentAt: sentWhileClosed }), say('Cy', 'Eric Simon')]);
    expect(snapshot(ctx, round.id).leaderboard.map((r) => [r.name, r.count])).toEqual([
      ['Byron Lazine', 1],
      ['Eric Simon', 1],
    ]);
  });

  it('reuses an existing nominee when a review item is resolved with a name already on the list', () => {
    const { ctx, event, round, say } = setup('Byron Lazine\nByron Smith');
    ingestMessages(ctx, event.id, [say('Ann', 'Byron')]);
    const item = snapshot(ctx, round.id).review[0]!;
    resolveSubmission(ctx, item.submissionId, { newName: 'byron lazine' });
    const board = snapshot(ctx, round.id).leaderboard;
    expect(board.filter((r) => r.name.toLowerCase() === 'byron lazine')).toHaveLength(1);
    expect(board.find((r) => r.name === 'Byron Lazine')?.count).toBe(1);
  });

  it('treats the same display name on two platforms as two people', () => {
    const { ctx, event, round, say } = setup('Byron Lazine\nEric Simon');
    ingestMessages(ctx, event.id, [
      say('Alex', 'Byron Lazine', { connector: 'extension' }),
      say('Alex', 'Eric Simon', { connector: 'import' }),
    ]);
    expect(snapshot(ctx, round.id).stats.uniqueParticipants).toBe(2);
  });
});
