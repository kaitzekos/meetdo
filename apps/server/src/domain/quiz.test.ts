import { describe, expect, it } from 'vitest';
import { acceptsAnswer, answerPoints, nicknameKey, standings } from './quiz';

describe('answerPoints', () => {
  const limitMs = 20_000;
  it('gives 1000 for an instant correct answer and 500 at time-up', () => {
    expect(answerPoints({ correct: true, elapsedMs: 0, limitMs })).toBe(1000);
    expect(answerPoints({ correct: true, elapsedMs: 10_000, limitMs })).toBe(750);
    expect(answerPoints({ correct: true, elapsedMs: 20_000, limitMs })).toBe(500);
  });
  it('gives the time-up rate inside the grace window, never less', () => {
    expect(answerPoints({ correct: true, elapsedMs: 20_200, limitMs })).toBe(500);
  });
  it('gives 0 for a wrong answer', () => {
    expect(answerPoints({ correct: false, elapsedMs: 0, limitMs })).toBe(0);
  });
  it('applies the multiplier and rounds', () => {
    expect(answerPoints({ correct: true, elapsedMs: 0, limitMs, multiplier: 2 })).toBe(2000);
    expect(answerPoints({ correct: true, elapsedMs: 1, limitMs: 3, multiplier: 1 })).toBe(833);
  });
});

describe('acceptsAnswer', () => {
  const start = 1_000;
  it('accepts answers up to time-up plus 250ms grace', () => {
    expect(acceptsAnswer(start, 20_000, start)).toBe(true);
    expect(acceptsAnswer(start, 20_000, start + 20_000)).toBe(true);
    expect(acceptsAnswer(start, 20_000, start + 20_250)).toBe(true);
  });
  it('rejects late answers and answers before the start', () => {
    expect(acceptsAnswer(start, 20_000, start + 20_251)).toBe(false);
    expect(acceptsAnswer(start, 20_000, start - 1)).toBe(false);
  });
});

describe('standings', () => {
  const players = [
    { id: 'a', nickname: 'Ana' },
    { id: 'b', nickname: 'Bo' },
    { id: 'c', nickname: 'Cy' },
  ];
  const questions = [
    { id: 'q1', limitMs: 20_000 },
    { id: 'q2', limitMs: 20_000 },
  ];

  it('ranks by score', () => {
    const r = standings({
      players,
      questions,
      answers: [
        { playerId: 'a', questionId: 'q1', points: 500, elapsedMs: 20_000 },
        { playerId: 'b', questionId: 'q1', points: 900, elapsedMs: 4_000 },
      ],
    });
    expect(r.map((s) => [s.nickname, s.rank, s.score])).toEqual([
      ['Bo', 1, 900],
      ['Ana', 2, 500],
      ['Cy', 3, 0],
    ]);
  });

  it('breaks score ties by total answer time, counting a missed question as its full limit', () => {
    const r = standings({
      players,
      questions,
      answers: [
        { playerId: 'a', questionId: 'q1', points: 800, elapsedMs: 8_000 },
        { playerId: 'a', questionId: 'q2', points: 0, elapsedMs: 3_000 },
        // Bo has the same score but skipped q2, so q2 costs the full 20s.
        { playerId: 'b', questionId: 'q1', points: 800, elapsedMs: 8_000 },
      ],
    });
    expect(r.map((s) => [s.nickname, s.rank, s.timeMs])).toEqual([
      ['Ana', 1, 11_000],
      ['Bo', 2, 28_000],
      ['Cy', 3, 40_000],
    ]);
  });

  it('shares a rank when score and time are level', () => {
    const r = standings({
      players,
      questions: [questions[0]!],
      answers: [
        { playerId: 'a', questionId: 'q1', points: 700, elapsedMs: 12_000 },
        { playerId: 'b', questionId: 'q1', points: 700, elapsedMs: 12_000 },
      ],
    });
    expect(r.map((s) => s.rank)).toEqual([1, 1, 3]);
  });

  it('ignores answers to questions that are not revealed yet', () => {
    const r = standings({
      players,
      questions: [questions[0]!],
      answers: [{ playerId: 'c', questionId: 'q2', points: 1000, elapsedMs: 0 }],
    });
    expect(r.every((s) => s.score === 0)).toBe(true);
  });
});

describe('nicknameKey', () => {
  it('treats case, accents and spacing as the same nickname', () => {
    expect(nicknameKey('  José   M ')).toBe(nicknameKey('jose m'));
  });
});
