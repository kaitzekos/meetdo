import { beforeAll, describe, expect, it } from 'vitest';
import type { NormalizedChatMessage } from '@meetdo/shared';
import { createEvent, getEvent, readActiveItem, updateSettings } from '../events/service';
import { ingestMessages } from '../ingest/service';
import { registerNominationsRouter } from '../nominations/router';
import { createRound, setRoundState, snapshot } from '../nominations/service';
import { testContext } from '../test/helpers';
import { registerQaRouter } from './router';
import { createQuestion, isPublic, listQuestions, setQuestionStatus, setReply, starQuestion, toggleVote, votedBy } from './service';

beforeAll(() => {
  // Registered in the app's order; the Q&A router asks to run first either way.
  registerQaRouter();
  registerNominationsRouter();
});

function setup(settings: Parameters<typeof updateSettings>[2] = {}) {
  const t = testContext();
  const event = createEvent(t.ctx, 'Town hall');
  updateSettings(t.ctx, event.id, settings);
  const ask = (text: string, deviceId = 'device-a', authorName: string | null = null) =>
    createQuestion(t.ctx, event.id, { text, authorName, deviceId, source: 'meetdo' });
  let n = 0;
  const say = (senderName: string, text: string, extra: Partial<NormalizedChatMessage> = {}): NormalizedChatMessage => ({
    connector: 'zoom-webhook',
    platformMessageId: `m${++n}`,
    senderId: `u-${senderName}`,
    senderName,
    text,
    sentAt: t.advance(1000),
    ...extra,
  });
  const qs = () => listQuestions(t.ctx, event.id);
  return { ...t, event, ask, say, qs };
}

describe('asking and moderation', () => {
  it('goes live at once when moderation is off', () => {
    const { ask, qs } = setup();
    const q = ask('  When does the second half start?  ', 'd1', 'Ann');
    expect(q).toMatchObject({ status: 'live', text: 'When does the second half start?', authorName: 'Ann', votes: 0, reply: null });
    expect(qs().filter(isPublic).map((x) => x.id)).toEqual([q.id]);
  });

  it('waits for approval when moderation is on, and stays out of the public list until then', () => {
    const { ctx, ask, qs, sent, event } = setup({ qaModeration: true });
    const q = ask('Is there a recording?');
    expect(q.status).toBe('pending');
    expect(q.authorName).toBeNull();
    expect(qs().filter(isPublic)).toEqual([]);
    const lastPublic = sent.filter((s) => s.type === 'qa:public' && s.eventId === event.id).at(-1);
    expect(lastPublic?.payload).toEqual([]);

    setQuestionStatus(ctx, q.id, 'live');
    expect(qs()[0]!.status).toBe('live');
    expect(qs().filter(isPublic)).toHaveLength(1);
    expect(sent.filter((s) => s.type === 'qa:all').at(-1)?.scope).toBe('staff');
  });

  it('marks answered, dismisses and keeps a single host reply', () => {
    const { ctx, ask, qs } = setup();
    const q = ask('Will slides be shared?');
    setReply(ctx, q.id, 'Yes, by email tomorrow.');
    setReply(ctx, q.id, 'Yes, on the event page tomorrow.');
    expect(qs()[0]!.reply).toBe('Yes, on the event page tomorrow.');
    setQuestionStatus(ctx, q.id, 'answered');
    expect(qs()[0]!.status).toBe('answered');
    setReply(ctx, q.id, '   ');
    expect(qs()[0]!.reply).toBeNull();
    setQuestionStatus(ctx, q.id, 'hidden');
    expect(qs().filter(isPublic)).toEqual([]);
  });
});

describe('upvotes', () => {
  it('toggles one vote per device', () => {
    const { ctx, event, ask, qs } = setup();
    const q = ask('Can we get the deck?');
    expect(toggleVote(ctx, event.id, q.id, 'd1')).toEqual({ voted: true, votes: 1 });
    expect(toggleVote(ctx, event.id, q.id, 'd2')).toEqual({ voted: true, votes: 2 });
    expect(votedBy(ctx, event.id, 'd1')).toEqual([q.id]);
    // A second tap from the same device takes the vote back instead of counting twice.
    expect(toggleVote(ctx, event.id, q.id, 'd1')).toEqual({ voted: false, votes: 1 });
    expect(votedBy(ctx, event.id, 'd1')).toEqual([]);
    expect(toggleVote(ctx, event.id, q.id, 'd1')).toEqual({ voted: true, votes: 2 });
    expect(qs()[0]!.votes).toBe(2);
  });

  it('only counts votes on live questions of the same event', () => {
    const { ctx, event, ask } = setup({ qaModeration: true });
    const q = ask('Pending question?');
    expect(() => toggleVote(ctx, event.id, q.id, 'd1')).toThrow(/no longer taking votes/);
    setQuestionStatus(ctx, q.id, 'live');
    const other = createEvent(ctx, 'Other event');
    expect(() => toggleVote(ctx, other.id, q.id, 'd1')).toThrow(/not found/);
  });
});

describe('starring', () => {
  it('stars one question at a time and puts it on the presenter screen', () => {
    const { ctx, event, ask, qs } = setup();
    const a = ask('First?');
    const b = ask('Second?');
    starQuestion(ctx, a.id, true);
    starQuestion(ctx, b.id, true);
    expect(qs().filter((q) => q.pinned).map((q) => q.id)).toEqual([b.id]);
    expect(readActiveItem(getEvent(ctx, event.id)!)).toEqual({ module: 'qa', id: b.id });

    starQuestion(ctx, a.id, false);
    expect(readActiveItem(getEvent(ctx, event.id)!)).toEqual({ module: 'qa', id: b.id });
    starQuestion(ctx, b.id, false);
    expect(readActiveItem(getEvent(ctx, event.id)!)).toBeNull();
  });

  it('refuses to star pending questions and unstars dismissed ones', () => {
    const { ctx, ask, qs } = setup({ qaModeration: true });
    const q = ask('Hidden?');
    expect(() => starQuestion(ctx, q.id, true)).toThrow(/Approve/);
    setQuestionStatus(ctx, q.id, 'live');
    starQuestion(ctx, q.id, true);
    setQuestionStatus(ctx, q.id, 'hidden');
    expect(qs()[0]!.pinned).toBe(false);
  });
});

describe('chat to Q&A', () => {
  it('does nothing while the setting is off', () => {
    const { ctx, event, say, qs } = setup();
    ingestMessages(ctx, event.id, [say('Ann', 'Q: anyone there?'), say('Bo', 'Is this on?')]);
    expect(qs()).toEqual([]);
  });

  it('takes "Q:" messages and messages ending in "?"', () => {
    const { ctx, event, say, qs } = setup({ chatToQa: true });
    ingestMessages(ctx, event.id, [
      say('Ann', 'q:   what is the wifi password'),
      say('Bo', 'Where do we park?'),
      say('Cy', 'hello everyone'),
      say('Di', '???'),
      say('Ed', 'Q:'),
    ]);
    expect(qs().map((q) => [q.text, q.authorName, q.source, q.status])).toEqual([
      ['what is the wifi password', 'Ann', 'zoom-webhook', 'live'],
      ['Where do we park?', 'Bo', 'zoom-webhook', 'live'],
    ]);
  });

  it('applies moderation to chat questions', () => {
    const { ctx, event, say, qs } = setup({ chatToQa: true, qaModeration: true });
    ingestMessages(ctx, event.id, [say('Ann', 'Q: lunch at noon?')]);
    expect(qs()[0]!.status).toBe('pending');
  });

  it('skips audience-page messages: those are nominations', () => {
    const { ctx, event, say, qs } = setup({ chatToQa: true });
    ingestMessages(ctx, event.id, [say('Ann', 'Q: is this a question?', { connector: 'meetdo', senderId: 'device-1' })]);
    expect(qs()).toEqual([]);
  });

  it('during an open round only "Q:" counts, so "Byron?" stays a nomination', () => {
    const { ctx, event, say, qs } = setup({ chatToQa: true });
    const round = createRound(ctx, event.id, 'Best speaker', 'Byron Lazine');
    setRoundState(ctx, round.id, 'open');
    ingestMessages(ctx, event.id, [say('Ann', 'Byron?'), say('Bo', 'Q: when are results announced?')]);
    expect(qs().map((q) => q.text)).toEqual(['when are results announced?']);
    // The question was consumed and never reached nominations; the "Byron?" message did.
    expect(snapshot(ctx, round.id).stats.rawSubmissions).toBe(1);

    setRoundState(ctx, round.id, 'closed');
    ingestMessages(ctx, event.id, [say('Cy', 'Byron?')]);
    expect(qs().map((q) => q.text)).toEqual(['when are results announced?', 'Byron?']);
  });
});
