import { describe, expect, it } from 'vitest';
import type { QuizPublic } from '@meetdo/shared';
import { createEvent, getEvent, readActiveItem } from '../events/service';
import { testContext } from '../test/helpers';
import { answer, control, createQuiz, getQuiz, join, playerView, publicQuizFor, publicView, saveQuiz } from './service';

function setup() {
  const t = testContext();
  const event = createEvent(t.ctx, 'Team night');
  const quiz = createQuiz(t.ctx, event.id, 'Warm-up');
  saveQuiz(t.ctx, quiz.id, {
    title: 'Warm-up',
    questions: [
      { text: 'Capital of France?', options: ['Paris', 'Lyon'], correctIndex: 0, timeLimitS: 20, multiplier: 1 },
      { text: '2 + 2?', options: ['3', '4', '5'], correctIndex: 1, timeLimitS: 10, multiplier: 2 },
    ],
  });
  const view = () => publicView(t.ctx, getQuiz(t.ctx, quiz.id)!);
  const me = (device: string) => playerView(t.ctx, getQuiz(t.ctx, quiz.id)!, device);
  return { ...t, event, quiz, view, me };
}

describe('quiz flow', () => {
  it('runs lobby, question, reveal, leaderboard and podium', () => {
    const { ctx, event, quiz, view, me, advance, sent } = setup();
    control(ctx, quiz.id, 'lobby');
    expect(readActiveItem(getEvent(ctx, event.id)!)).toEqual({ module: 'quiz', id: quiz.id });
    join(ctx, quiz.id, 'device-a', 'Ana');
    join(ctx, quiz.id, 'device-b', 'Bo');
    expect(view().players).toEqual(['Ana', 'Bo']);

    control(ctx, quiz.id, 'next');
    const q = view();
    expect(q.state).toBe('question');
    expect(q.question).toMatchObject({ text: 'Capital of France?', endsAt: q.now + 20_000 });
    expect(q.reveal).toBeUndefined();

    advance(5_000);
    answer(ctx, quiz.id, 'device-a', 0, 0); // correct after 5s
    advance(5_000);
    answer(ctx, quiz.id, 'device-b', 0, 1); // wrong
    // Nothing about correctness leaks before the reveal.
    expect(me('device-a')).toMatchObject({ score: 0, answer: { option: 0, points: null, correct: null } });

    control(ctx, quiz.id, 'end');
    expect(view().reveal).toEqual({ correctIndex: 0, counts: [1, 1] });
    expect(me('device-a')).toMatchObject({ score: 875, rank: 1, answer: { points: 875, correct: true } });
    expect(me('device-b')).toMatchObject({ score: 0, rank: 2, answer: { points: 0, correct: false } });

    control(ctx, quiz.id, 'leaderboard');
    expect(view().leaderboard?.current.map((r) => r.nickname)).toEqual(['Ana', 'Bo']);

    control(ctx, quiz.id, 'next');
    answer(ctx, quiz.id, 'device-b', 1, 1); // instant, double points
    control(ctx, quiz.id, 'end');
    control(ctx, quiz.id, 'leaderboard');
    const lb = view().leaderboard!;
    expect(lb.previous.map((r) => r.nickname)).toEqual(['Ana', 'Bo']);
    expect(lb.current.map((r) => [r.nickname, r.score])).toEqual([
      ['Bo', 2000],
      ['Ana', 875],
    ]);

    expect(() => control(ctx, quiz.id, 'next')).toThrow(/last question/);
    control(ctx, quiz.id, 'finish');
    expect(view().final?.map((r) => r.rank)).toEqual([1, 2]);
    expect(sent.some((s) => s.type === 'quiz:state' && (s.payload as QuizPublic).state === 'finished')).toBe(true);
  });

  it('rejects duplicate nicknames politely and keeps one player per device', () => {
    const { ctx, quiz } = setup();
    control(ctx, quiz.id, 'lobby');
    join(ctx, quiz.id, 'device-a', 'Ana');
    expect(() => join(ctx, quiz.id, 'device-b', ' ana ')).toThrow(/already took/);
    expect(join(ctx, quiz.id, 'device-a', 'Someone else').nickname).toBe('Ana');
  });

  it('accepts one answer per player and rejects late ones', () => {
    const { ctx, quiz, view, advance } = setup();
    control(ctx, quiz.id, 'lobby');
    join(ctx, quiz.id, 'device-a', 'Ana');
    join(ctx, quiz.id, 'device-b', 'Bo');
    join(ctx, quiz.id, 'device-c', 'Cy');
    control(ctx, quiz.id, 'next');
    answer(ctx, quiz.id, 'device-a', 0, 1);
    expect(() => answer(ctx, quiz.id, 'device-a', 0, 0)).toThrow(/already locked in/);

    advance(20_250);
    answer(ctx, quiz.id, 'device-b', 0, 0); // inside the grace window
    advance(1);
    expect(() => answer(ctx, quiz.id, 'device-c', 0, 0)).toThrow(/Time is up/);
    // The late attempt also locked the question: the server is the clock.
    expect(view().state).toBe('reveal');
    expect(view().reveal?.counts).toEqual([1, 1]);
  });

  it('locks the question on read once time is up, even without the timer', () => {
    const { ctx, event, quiz, advance } = setup();
    control(ctx, quiz.id, 'lobby');
    control(ctx, quiz.id, 'next');
    advance(21_000);
    expect(publicQuizFor(ctx, event.id, null)?.state).toBe('reveal');
  });

  it('allows one running quiz per event and no edits once started', () => {
    const { ctx, event, quiz } = setup();
    const other = createQuiz(ctx, event.id, 'Second');
    saveQuiz(ctx, other.id, { title: 'Second', questions: [{ text: 'Q', options: ['a', 'b'], correctIndex: 0, timeLimitS: 20, multiplier: 1 }] });
    control(ctx, quiz.id, 'lobby');
    expect(() => control(ctx, other.id, 'lobby')).toThrow(/still running/);
    expect(() => saveQuiz(ctx, quiz.id, { title: 'x', questions: [] })).toThrow(/Reset it/);
  });

  it('reset clears players and answers for a fresh run', () => {
    const { ctx, quiz, view } = setup();
    control(ctx, quiz.id, 'lobby');
    join(ctx, quiz.id, 'device-a', 'Ana');
    control(ctx, quiz.id, 'next');
    answer(ctx, quiz.id, 'device-a', 0, 0);
    control(ctx, quiz.id, 'finish');
    control(ctx, quiz.id, 'reset');
    expect(view()).toMatchObject({ state: 'draft', index: -1, playerCount: 0 });
  });
});
