import { beforeAll, describe, expect, it } from 'vitest';
import type { NormalizedChatMessage } from '@meetdo/shared';
import { createEvent } from '../../events/service';
import { ingestMessages } from '../../ingest/service';
import { testContext } from '../../test/helpers';
import { polls, pollResponses, questions, questionVotes } from '../../db/schema';
import { registerNominationsRouter } from '../../nominations/router';
import { createRound, resolveSubmission, setRoundState, snapshot } from '../../nominations/service';
import { bucketMessages, chatAnalytics, eventAnalytics, reportCsv } from './analytics';

beforeAll(() => registerNominationsRouter());

const T0 = 1_700_000_080_000; // 40 s into a minute

describe('bucketMessages', () => {
  it('counts per minute from the first message', () => {
    const s = bucketMessages([T0, T0 + 5_000, T0 + 65_000, T0 + 190_000]);
    expect(s.bucketMinutes).toBe(1);
    expect(s.start).toBe(T0 - 40_000);
    expect(s.counts).toEqual([2, 1, 0, 1]);
  });

  it('widens buckets for long events so the chart stays readable', () => {
    const s = bucketMessages([T0, T0 + 299 * 60_000], 100);
    expect(s.bucketMinutes).toBe(3);
    expect(s.counts.length).toBeLessThanOrEqual(100);
    expect(s.counts.reduce((a, b) => a + b, 0)).toBe(2);
  });

  it('is empty without messages', () => {
    expect(bucketMessages([])).toEqual({ start: null, bucketMinutes: 1, counts: [] });
  });
});

describe('chatAnalytics', () => {
  it('counts connectors, unique senders and identity strength per sender', () => {
    const a = chatAnalytics([
      { connector: 'zoom-webhook', senderKey: 'id:z:1', identityStrength: 'id', sentAt: T0 },
      { connector: 'zoom-webhook', senderKey: 'id:z:1', identityStrength: 'id', sentAt: T0 },
      { connector: 'youtube', senderKey: 'email:a@b.c', identityStrength: 'email', sentAt: T0 },
      { connector: 'meetdo', senderKey: 'device:x', identityStrength: 'name', sentAt: T0 },
    ]);
    expect(a.messages).toBe(4);
    expect(a.uniqueSenders).toBe(3);
    expect(a.identity).toEqual({ id: 1, email: 1, name: 1 });
    expect(a.byConnector[0]).toEqual({ connector: 'zoom-webhook', messages: 2 });
  });
});

describe('eventAnalytics', () => {
  function setup() {
    const t = testContext(T0);
    const event = createEvent(t.ctx, 'Awards night');
    let n = 0;
    const say = (senderName: string, text: string, extra: Partial<NormalizedChatMessage> = {}): NormalizedChatMessage => ({
      connector: 'zoom-webhook',
      platformMessageId: `m${++n}`,
      senderName,
      text,
      sentAt: t.advance(20_000),
      ...extra,
    });
    return { ...t, event, say };
  }

  it('matches the live leaderboard and splits review decisions', () => {
    const { ctx, event, say } = setup();
    const round = createRound(ctx, event.id, 'Best agent', 'Byron Lazine\nEric Simon');
    setRoundState(ctx, round.id, 'open');
    ingestMessages(ctx, event.id, [
      say('Ann', 'Byron Lazine', { senderId: 'u1' }),
      say('Bo', 'Eric Simon', { senderEmail: 'bo@example.com' }),
      say('Cy', 'Byron'),
      say('Di', 'xq zzv'),
      say('Ed', 'Byron Lazine', { connector: 'youtube' }),
    ]);
    const review = snapshot(ctx, round.id).review[0];
    if (review) resolveSubmission(ctx, review.submissionId, { ignore: true });

    const a = eventAnalytics(ctx, event.id)!;
    expect(a.chat.messages).toBe(5);
    expect(a.chat.uniqueSenders).toBe(5);
    expect(a.chat.identity).toEqual({ id: 1, email: 1, name: 3 });
    expect(a.chat.byConnector).toEqual([
      { connector: 'zoom-webhook', messages: 4 },
      { connector: 'youtube', messages: 1 },
    ]);
    expect(a.chat.series.counts.reduce((x, y) => x + y, 0)).toBe(5);

    const r = a.rounds[0]!;
    const live = snapshot(ctx, round.id);
    expect(r).toMatchObject({
      category: 'Best agent',
      state: 'open',
      rawSubmissions: live.stats.rawSubmissions,
      uniqueParticipants: live.stats.uniqueParticipants,
      validNominations: live.stats.validNominations,
    });
    expect(r.top.map((x) => [x.name, x.count])).toEqual(live.leaderboard.filter((x) => x.count > 0).slice(0, 3).map((x) => [x.name, x.count]));
    expect(r.top[0]).toMatchObject({ name: 'Byron Lazine', count: 3 });
    const d = r.decidedBy;
    expect(d.rule + d.ai + d.operator + d.none).toBe(r.rawSubmissions);
    expect(d.operator).toBe(review ? 1 : 0);
  });

  it('reports Q&A and polls only when they have rows', () => {
    const { ctx, event } = setup();
    let a = eventAnalytics(ctx, event.id)!;
    expect([a.qa, a.polls, a.quiz]).toEqual([null, null, null]);
    expect(a.rounds).toEqual([]);

    ctx.db.insert(questions).values({ id: 'q1', eventId: event.id, deviceId: 'd1', text: 'Why?', status: 'answered', createdAt: T0 }).run();
    ctx.db.insert(questions).values({ id: 'q2', eventId: event.id, deviceId: 'd2', text: 'How?', status: 'live', createdAt: T0 }).run();
    ctx.db.insert(questionVotes).values([{ questionId: 'q1', deviceId: 'd2' }, { questionId: 'q1', deviceId: 'd3' }]).run();
    ctx.db.insert(polls).values({ id: 'p1', eventId: event.id, type: 'rating', title: 'Rate it', createdAt: T0 }).run();
    ctx.db.insert(pollResponses).values({ id: 'r1', pollId: 'p1', deviceId: 'd1', value: '5', createdAt: T0 }).run();

    a = eventAnalytics(ctx, event.id)!;
    expect(a.qa).toEqual({ questions: 2, votes: 2, answered: 1 });
    expect(a.polls).toEqual({ polls: 1, responses: 1 });
    expect(a.quiz).toBeNull();
  });

  it('returns null for an unknown event', () => {
    const { ctx } = setup();
    expect(eventAnalytics(ctx, 'nope')).toBeNull();
  });
});

describe('reportCsv', () => {
  it('writes summary rows and neutralises spreadsheet formulas', () => {
    const t = testContext(T0);
    const event = createEvent(t.ctx, '=HYPERLINK("x")');
    const round = createRound(t.ctx, event.id, '+Best', '@Ann');
    setRoundState(t.ctx, round.id, 'open');
    ingestMessages(t.ctx, event.id, [{ connector: 'import', platformMessageId: 'a', senderName: 'Bo', text: '@Ann', sentAt: T0 }]);

    const out = reportCsv(eventAnalytics(t.ctx, event.id)!);
    const lines = out.trim().split('\r\n');
    expect(lines[0]).toBe('"section","item","metric","value"');
    expect(out).toContain(`"event","'=HYPERLINK(""x"")","code","${event.code}"`);
    expect(out).toContain('"chat","","messages","1"');
    expect(out).toContain('"chat","import","messages","1"');
    expect(out).toContain(`"nominations","'+Best","state","open"`);
    expect(out).not.toMatch(/(^|,)"[=+@-]/m);
  });
});
