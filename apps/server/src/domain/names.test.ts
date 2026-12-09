import { describe, expect, it } from 'vitest';
import { extractCandidate, jaroWinkler, matchCandidate, normalizeName, parseAliasList } from './names';

describe('normalizeName', () => {
  it('lowercases, strips accents, punctuation and extra spaces', () => {
    expect(normalizeName('  Byron   LAZINE! ')).toBe('byron lazine');
    expect(normalizeName('José Núñez')).toBe('jose nunez');
    expect(normalizeName("O'Brien-Smith")).toBe('obrien smith');
  });
});

describe('extractCandidate', () => {
  it('keeps plain names', () => {
    expect(extractCandidate('Byron Lazine')).toBe('Byron Lazine');
    expect(extractCandidate('byron lazine')).toBe('byron lazine');
  });
  it('strips nomination phrasing and mentions', () => {
    expect(extractCandidate('I nominate Eric Simon!!')).toBe('Eric Simon');
    expect(extractCandidate('my vote: @Eric Simon 🔥')).toBe('Eric Simon');
    expect(extractCandidate('Nominating byron')).toBe('byron');
  });
  it('rejects chatter, emoji, links and questions', () => {
    expect(extractCandidate('🔥🔥🔥')).toBeNull();
    expect(extractCandidate('lol')).toBeNull();
    expect(extractCandidate('hello everyone')).toBeNull();
    expect(extractCandidate('thanks so much this is great')).toBeNull();
    expect(extractCandidate('https://example.com')).toBeNull();
    expect(extractCandidate('can you hear me?')).toBeNull();
  });
});

describe('jaroWinkler', () => {
  it('scores identical 1 and similar strings high', () => {
    expect(jaroWinkler('byron', 'byron')).toBe(1);
    expect(jaroWinkler('byron lazine', 'byron lazzine')).toBeGreaterThan(0.95);
    expect(jaroWinkler('eric simon', 'byron lazine')).toBeLessThan(0.7);
  });
});

describe('parseAliasList', () => {
  it('parses "Canonical = alias, alias" lines', () => {
    expect(parseAliasList('Eric Simon = The Broke Agent, Broke Agent\n\nByron Lazine')).toEqual([
      { name: 'Eric Simon', aliases: ['The Broke Agent', 'Broke Agent'] },
      { name: 'Byron Lazine', aliases: [] },
    ]);
  });
});

const known = [
  { id: 'b', name: 'Byron Lazine', aliases: [] },
  { id: 'e', name: 'Eric Simon', aliases: ['The Broke Agent'] },
];

describe('matchCandidate', () => {
  it('matches exact names and aliases with full confidence', () => {
    expect(matchCandidate('byron lazine', known)).toMatchObject({ kind: 'match', nomineeId: 'b', confidence: 1 });
    expect(matchCandidate('the broke agent', known)).toMatchObject({ kind: 'match', nomineeId: 'e', confidence: 1 });
  });
  it('matches a unique first name confidently', () => {
    const r = matchCandidate('Byron', known);
    expect(r.kind).toBe('match');
    expect(r.confidence).toBeGreaterThanOrEqual(0.85);
  });
  it('flags a first name shared by two nominees as ambiguous', () => {
    const r = matchCandidate('Byron', [...known, { id: 'b2', name: 'Byron Smith', aliases: [] }]);
    expect(r.kind).toBe('ambiguous');
    expect(r.confidence).toBeLessThan(0.85);
  });
  it('matches first name plus last initial when only one nominee fits', () => {
    expect(matchCandidate('Byron L', known)).toMatchObject({ kind: 'match', nomineeId: 'b' });
    expect(matchCandidate('Byron L.', known)).toMatchObject({ kind: 'match', nomineeId: 'b' });
    const two = [...known, { id: 'b2', name: 'Byron Lane', aliases: [] }];
    expect(matchCandidate('Byron L', two).kind).toBe('ambiguous');
    expect(matchCandidate('Byron S', [...known, { id: 'b2', name: 'Byron Smith', aliases: [] }])).toMatchObject({ kind: 'match', nomineeId: 'b2' });
  });
  it('never turns a first name and initial into a new nominee on its own', () => {
    const r = matchCandidate('Maria K', known);
    expect(r.kind).toBe('new');
    expect(r.confidence).toBeLessThan(0.85);
  });
  it('matches small typos', () => {
    expect(matchCandidate('Byron Lazzine', known)).toMatchObject({ kind: 'match', nomineeId: 'b' });
  });
  it('proposes a new nominee for an unknown full name', () => {
    expect(matchCandidate('Tom Ferry', known)).toMatchObject({ kind: 'new', name: 'Tom Ferry' });
  });
  it('sends an unknown single word to review', () => {
    const r = matchCandidate('Tom', known);
    expect(r.kind).toBe('new');
    expect(r.confidence).toBeLessThan(0.85);
  });
});
