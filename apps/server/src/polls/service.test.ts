import { beforeAll, describe, expect, it } from 'vitest';
import type { NormalizedChatMessage, PollSummary } from '@meetdo/shared';
import { createEvent, getEvent, readActiveItem, setActiveItem, updateSettings } from '../events/service';
import { ingestMessages } from '../ingest/service';
import { registerNominationsRouter } from '../nominations/router';
import { createRound, setRoundState, snapshot as roundSnapshot } from '../nominations/service';
import { testContext } from '../test/helpers';
import { registerPollsRouter } from './router';
import {
  answersFor,
  createPoll,
  deletePoll,
  listPolls,
  publicPolls,
  reorderPolls,
  resetPoll,
  respond,
  setPollState,
  setResponseHidden,
  updatePoll,
  type PollInput,
} from './service';

beforeAll(() => {
  registerNominationsRouter();
  registerPollsRouter();
});

function setup(input: PollInput = { type: 'multiple_choice', title: 'Lunch?', options: ['Pizza', 'Tacos', 'Sushi'] }) {
  const t = testContext();
  const event = createEvent(t.ctx, 'All hands');
  const poll = createPoll(t.ctx, event.id, input);
  setPollState(t.ctx, poll.id, 'open');
  let n = 0;
  const say = (senderName: string, text: string, extra: Partial<NormalizedChatMessage> = {}): NormalizedChatMessage => ({
    connector: 'zoom-webhook',
    platformMessageId: `m${++n}`,
    senderName,
    text,
    sentAt: t.advance(1000),
    ...extra,
  });
  const get = (): PollSummary => listPolls(t.ctx, event.id).find((p) => p.id === poll.id)!;
  return { ...t, event, poll, say, get };
}

const counts = (p: PollSummary) => (p.results?.type === 'multiple_choice' || p.results?.type === 'rating' ? p.results.counts : null);

describe('one response per device', () => {
  it('replaces a single-choice vote with the latest one', () => {
    const { ctx, poll, get } = setup();
    respond(ctx, poll.id, 'dev-1', { choices: [0] });
    respond(ctx, poll.id, 'dev-2', { choices: [0] });
    expect(respond(ctx, poll.id, 'dev-1', { choices: [2] })).toEqual({ choices: [2] });
    expect(counts(get())).toEqual([1, 0, 1]);
    expect(get().respondents).toBe(2);
  });

  it('rejects several choices on a single-choice poll and accepts them on multi-select', () => {
    const { ctx, poll, get } = setup();
    expect(() => respond(ctx, poll.id, 'dev-1', { choices: [0, 1] })).toThrow('Pick one option.');
    expect(() => respond(ctx, poll.id, 'dev-1', { choices: [3] })).toThrow('not on this poll');
    updatePoll(ctx, poll.id, { multiSelect: true });
    respond(ctx, poll.id, 'dev-1', { choices: [1, 0, 1] });
    respond(ctx, poll.id, 'dev-1', { choices: [1, 2] });
    expect(counts(get())).toEqual([0, 1, 1]);
  });

  it('collects up to three different words per device for a word cloud', () => {
    const { ctx, poll, get } = setup({ type: 'word_cloud', title: 'One word for today' });
    respond(ctx, poll.id, 'dev-1', { text: 'Calm' });
    respond(ctx, poll.id, 'dev-1', { text: 'calm!' });
    respond(ctx, poll.id, 'dev-1', { text: 'busy' });
    expect(respond(ctx, poll.id, 'dev-1', { text: 'fun' })).toEqual({ words: ['Calm', 'busy', 'fun'] });
    expect(() => respond(ctx, poll.id, 'dev-1', { text: 'tired' })).toThrow('3 words');
    respond(ctx, poll.id, 'dev-2', { text: 'CALM' });
    const r = get().results;
    expect(r?.type === 'word_cloud' && r.words[0]).toEqual({ word: 'Calm', count: 2 });
  });

  it('keeps the latest rating and reports the average', () => {
    const { ctx, poll, get } = setup({ type: 'rating', title: 'How was it?', scale: 10 });
    respond(ctx, poll.id, 'dev-1', { rating: 3 });
    respond(ctx, poll.id, 'dev-1', { rating: 9 });
    respond(ctx, poll.id, 'dev-2', { rating: 7 });
    expect(() => respond(ctx, poll.id, 'dev-2', { rating: 11 })).toThrow('1 to 10');
    const r = get().results;
    expect(r?.type === 'rating' && r.average).toBe(8);
    expect(counts(get())?.[8]).toBe(1);
  });

  it('replaces open text, and a hidden answer stays hidden from the audience after an edit', () => {
    const { ctx, event, poll, get, advance } = setup({ type: 'open_text', title: 'Questions for next time?' });
    respond(ctx, poll.id, 'dev-1', { text: 'first draft' });
    advance(1000);
    respond(ctx, poll.id, 'dev-2', { text: 'something rude' });
    advance(1000);
    respond(ctx, poll.id, 'dev-1', { text: 'More demos please' });
    const r = get().results;
    if (r?.type !== 'open_text') throw new Error('expected open text');
    expect(r.responses.map((x) => x.text)).toEqual(['More demos please', 'something rude']);
    setResponseHidden(ctx, poll.id, r.responses[1]!.id, true);
    respond(ctx, poll.id, 'dev-2', { text: 'still rude' });
    const pub = publicPolls(ctx, event.id)[0]!.results;
    expect(pub?.type === 'open_text' && pub.responses).toEqual([{ id: expect.any(String), text: 'More demos please' }]);
  });

  it('refuses answers once the poll is closed', () => {
    const { ctx, poll } = setup();
    setPollState(ctx, poll.id, 'closed');
    expect(() => respond(ctx, poll.id, 'dev-1', { choices: [0] })).toThrow('closed');
  });

  it('remembers what each device sent', () => {
    const { ctx, event, poll } = setup();
    respond(ctx, poll.id, 'dev-1', { choices: [1] });
    expect(answersFor(ctx, event.id, 'dev-1')).toEqual({ [poll.id]: { choices: [1] } });
    expect(answersFor(ctx, event.id, 'dev-2')).toEqual({});
  });
});

describe('staff controls', () => {
  it('puts a poll on the presenter screen when it opens, and leaves the screen alone when it closes', () => {
    const { ctx, event, poll } = setup();
    const onScreen = () => readActiveItem(getEvent(ctx, event.id)!);
    expect(onScreen()).toEqual({ module: 'polls', id: poll.id });
    setActiveItem(ctx, event.id, { module: 'qa', id: 'top' });
    setPollState(ctx, poll.id, 'closed');
    expect(onScreen()).toEqual({ module: 'qa', id: 'top' });
    setPollState(ctx, poll.id, 'open');
    expect(onScreen()).toEqual({ module: 'polls', id: poll.id });
  });

  it('keeps one poll open per event', () => {
    const { ctx, event, poll } = setup();
    const second = createPoll(ctx, event.id, { type: 'rating', title: 'Rate the venue' });
    setPollState(ctx, second.id, 'open');
    expect(listPolls(ctx, event.id).map((p) => [p.title, p.state])).toEqual([
      ['Lunch?', 'closed'],
      ['Rate the venue', 'open'],
    ]);
    expect(publicPolls(ctx, event.id).some((p) => p.id === poll.id)).toBe(true);
  });

  it('hides results from the audience until the poll closes', () => {
    const { ctx, event, poll } = setup();
    updatePoll(ctx, poll.id, { hideResults: true });
    respond(ctx, poll.id, 'dev-1', { choices: [0] });
    expect(publicPolls(ctx, event.id)[0]).toMatchObject({ respondents: 1, results: null });
    expect(listPolls(ctx, event.id)[0]!.results).not.toBeNull();
    setPollState(ctx, poll.id, 'closed');
    expect(publicPolls(ctx, event.id)[0]!.results).toEqual({ type: 'multiple_choice', counts: [1, 0, 0] });
  });

  it('keeps drafts off audience screens', () => {
    const { ctx, event } = setup();
    createPoll(ctx, event.id, { type: 'word_cloud', title: 'Draft' });
    expect(publicPolls(ctx, event.id).map((p) => p.title)).toEqual(['Lunch?']);
  });

  it('resets results and tells the audience', () => {
    const { ctx, poll, get, sent } = setup();
    respond(ctx, poll.id, 'dev-1', { choices: [0] });
    resetPoll(ctx, poll.id);
    expect(get().respondents).toBe(0);
    expect(sent.some((s) => s.type === 'polls:reset')).toBe(true);
  });

  it('only allows shape changes before anyone answers', () => {
    const { ctx, poll } = setup();
    updatePoll(ctx, poll.id, { options: ['Pizza', 'Tacos', 'Sushi', 'Salad'] });
    respond(ctx, poll.id, 'dev-1', { choices: [3] });
    expect(updatePoll(ctx, poll.id, { options: ['Pizza', 'Tacos', 'Sushi', 'Salads'] }).options[3]).toBe('Salads');
    expect(() => updatePoll(ctx, poll.id, { options: ['Pizza', 'Tacos'] })).toThrow('Reset the results');
    expect(() => updatePoll(ctx, poll.id, { type: 'rating' })).toThrow('Reset the results');
  });

  it('validates multiple-choice options', () => {
    const { ctx, event } = setup();
    expect(() => createPoll(ctx, event.id, { type: 'multiple_choice', title: 'Q', options: ['Only one', ' '] })).toThrow('at least two');
    expect(() => createPoll(ctx, event.id, { type: 'rating', title: '  ' })).toThrow('question');
  });

  it('reorders and deletes polls', () => {
    const { ctx, event, poll } = setup();
    const b = createPoll(ctx, event.id, { type: 'rating', title: 'B' });
    const c = createPoll(ctx, event.id, { type: 'rating', title: 'C' });
    reorderPolls(ctx, event.id, [c.id, poll.id]);
    expect(listPolls(ctx, event.id).map((p) => p.title)).toEqual(['C', 'Lunch?', 'B']);
    deletePoll(ctx, b.id);
    expect(listPolls(ctx, event.id).map((p) => p.title)).toEqual(['C', 'Lunch?']);
  });
});

describe('chat letter votes', () => {
  it('counts lone letters and numbers while chat-to-polls is on, latest vote per sender', () => {
    const { ctx, event, say, get } = setup();
    updateSettings(ctx, event.id, { chatToPolls: true });
    ingestMessages(ctx, event.id, [say('Ann', 'a'), say('Bo', 'B!'), say('Cy', '  c '), say('Di', '2'), say('Ann', 'c')]);
    expect(counts(get())).toEqual([0, 2, 2]);
    expect(get().respondents).toBe(4);
  });

  it('does nothing when chat-to-polls is off', () => {
    const { ctx, event, say, get } = setup();
    ingestMessages(ctx, event.id, [say('Ann', 'a')]);
    expect(get().respondents).toBe(0);
  });

  it('ignores the meetdo audience page, other poll types and closed polls', () => {
    const { ctx, event, poll, say, get } = setup();
    updateSettings(ctx, event.id, { chatToPolls: true });
    ingestMessages(ctx, event.id, [say('Ann', 'a', { connector: 'meetdo', senderId: 'device-1234' })]);
    expect(get().respondents).toBe(0);
    setPollState(ctx, poll.id, 'closed');
    ingestMessages(ctx, event.id, [say('Bo', 'a')]);
    expect(get().respondents).toBe(0);
    const rating = createPoll(ctx, event.id, { type: 'rating', title: 'Rate it' });
    setPollState(ctx, rating.id, 'open');
    ingestMessages(ctx, event.id, [say('Cy', '4')]);
    expect(listPolls(ctx, event.id).find((p) => p.id === rating.id)!.respondents).toBe(0);
  });

  it('ignores votes sent before the poll opened, such as a pasted old log', () => {
    const { ctx, event, say, get, at } = setup();
    updateSettings(ctx, event.id, { chatToPolls: true });
    ingestMessages(ctx, event.id, [say('Ann', 'a', { sentAt: at() - 60_000 })]);
    expect(get().respondents).toBe(0);
  });

  it('keeps the newest vote when messages arrive out of order', () => {
    const { ctx, event, say, get, at } = setup();
    updateSettings(ctx, event.id, { chatToPolls: true });
    const newer = say('Ann', 'b');
    const older = say('Ann', 'a', { sentAt: at() - 1500 });
    ingestMessages(ctx, event.id, [newer, older]);
    expect(counts(get())).toEqual([0, 1, 0]);
  });

  it('consumes letter votes before nominations, and leaves other chat to them', () => {
    const { ctx, event, say, get } = setup();
    updateSettings(ctx, event.id, { chatToPolls: true });
    const round = createRound(ctx, event.id, 'Best talk');
    setRoundState(ctx, round.id, 'open');
    ingestMessages(ctx, event.id, [say('Ann', 'B'), say('Bo', 'Grace Hopper')]);
    expect(counts(get())).toEqual([0, 1, 0]);
    expect(roundSnapshot(ctx, round.id).stats.rawSubmissions).toBe(1);
  });
});
