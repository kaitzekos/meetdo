/** Answers that arrive this long after time-up still count, to absorb network latency. */
export const ANSWER_GRACE_MS = 250;

/** True when an answer at `now` falls inside the question's window (plus grace). */
export function acceptsAnswer(startedAt: number, limitMs: number, now: number, graceMs = ANSWER_GRACE_MS): boolean {
  return now >= startedAt && now <= startedAt + limitMs + graceMs;
}

/**
 * Points for one answer: wrong or missing earns 0; a correct answer earns 1000 at once,
 * falling linearly to 500 at time-up (answers in the grace window get the time-up rate).
 */
export function answerPoints(a: { correct: boolean; elapsedMs: number; limitMs: number; multiplier?: number }): number {
  if (!a.correct) return 0;
  const t = Math.min(1, Math.max(0, a.elapsedMs / a.limitMs));
  return Math.round(1000 * (a.multiplier ?? 1) * (1 - 0.5 * t));
}

export interface StandingInput {
  players: { id: string; nickname: string }[];
  /** Only questions whose answers are revealed. */
  questions: { id: string; limitMs: number }[];
  answers: { playerId: string; questionId: string; points: number; elapsedMs: number }[];
}

export interface Standing {
  id: string;
  nickname: string;
  rank: number;
  score: number;
  /** Total answer time; a missed question counts as its full time limit. */
  timeMs: number;
}

/**
 * Ranks players by score, then by total answer time (faster wins), then by nickname for a stable order.
 * Players level on both score and time share a rank.
 */
export function standings({ players, questions, answers }: StandingInput): Standing[] {
  const limits = new Map(questions.map((q) => [q.id, q.limitMs]));
  const totals = new Map(players.map((p) => [p.id, { score: 0, timeMs: 0, answered: new Set<string>() }]));
  for (const a of answers) {
    const t = totals.get(a.playerId);
    const limit = limits.get(a.questionId);
    if (!t || limit === undefined) continue;
    t.score += a.points;
    t.timeMs += Math.min(a.elapsedMs, limit);
    t.answered.add(a.questionId);
  }
  const rows = players.map((p) => {
    const t = totals.get(p.id)!;
    let timeMs = t.timeMs;
    for (const q of questions) if (!t.answered.has(q.id)) timeMs += q.limitMs;
    return { id: p.id, nickname: p.nickname, score: t.score, timeMs, rank: 0 };
  });
  rows.sort((a, b) => b.score - a.score || a.timeMs - b.timeMs || a.nickname.localeCompare(b.nickname));
  rows.forEach((r, i) => {
    const prev = rows[i - 1];
    r.rank = prev && prev.score === r.score && prev.timeMs === r.timeMs ? prev.rank : i + 1;
  });
  return rows;
}

/** Nicknames compare without case, accents or extra spaces, so "Ana" and " ana " clash. */
export const nicknameKey = (s: string) =>
  s
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
