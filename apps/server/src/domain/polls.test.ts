import { describe, expect, it } from 'vitest';
import { normalizeWord, parseChatChoice, tallyChoices, tallyRatings, tallyWords } from './polls';

describe('parseChatChoice', () => {
  it('reads a lone letter in any case, with spaces and punctuation', () => {
    expect(parseChatChoice('b', 3)).toBe(1);
    expect(parseChatChoice('B!', 3)).toBe(1);
    expect(parseChatChoice('  c ', 3)).toBe(2);
    expect(parseChatChoice('(a).', 3)).toBe(0);
    expect(parseChatChoice('C?!', 3)).toBe(2);
  });

  it('reads the option number', () => {
    expect(parseChatChoice('1', 3)).toBe(0);
    expect(parseChatChoice(' 3. ', 3)).toBe(2);
    expect(parseChatChoice('10', 10)).toBe(9);
  });

  it('ignores letters and numbers past the last option', () => {
    expect(parseChatChoice('d', 3)).toBeNull();
    expect(parseChatChoice('4', 3)).toBeNull();
    expect(parseChatChoice('0', 3)).toBeNull();
  });

  it('ignores anything that is more than a single choice', () => {
    for (const text of ['ab', 'a b', 'b is best', 'I think C', 'hello', '', '!!', '👍', 'b👍', '1, 2'])
      expect(parseChatChoice(text, 5), text).toBeNull();
  });
});

describe('word cloud words', () => {
  it('normalizes spacing and surrounding punctuation, keyed case-insensitively', () => {
    expect(normalizeWord('  Pizza!! ')).toEqual({ key: 'pizza', display: 'Pizza' });
    expect(normalizeWord('ice   cream')).toEqual({ key: 'ice cream', display: 'ice cream' });
    expect(normalizeWord(' ?! ')).toBeNull();
  });

  it('counts words case-insensitively, showing the first spelling, most frequent first', () => {
    expect(tallyWords(['Pizza', 'pizza', 'PIZZA!', 'tacos', 'Sushi', 'sushi'])).toEqual([
      { word: 'Pizza', count: 3 },
      { word: 'Sushi', count: 2 },
      { word: 'tacos', count: 1 },
    ]);
  });
});

describe('tallies', () => {
  it('counts each option once per answer', () => {
    expect(tallyChoices([[0], [1], [1], [0, 2], [2, 2]], 3)).toEqual([2, 2, 2]);
    expect(tallyChoices([[5], [-1]], 3)).toEqual([0, 0, 0]);
  });

  it('gives the rating distribution and average', () => {
    expect(tallyRatings([5, 4, 4, 3], 5)).toEqual({ counts: [0, 0, 1, 2, 1], average: 4 });
    expect(tallyRatings([], 10)).toEqual({ counts: new Array(10).fill(0), average: null });
    expect(tallyRatings([0, 6, 2.5], 5).average).toBeNull();
  });
});
