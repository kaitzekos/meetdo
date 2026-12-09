import { and, asc, count, eq, inArray, sql } from 'drizzle-orm';
import {
  nicknameSchema,
  type ActiveItem,
  type QuizAction,
  type QuizDetail,
  type QuizMe,
  type QuizPublic,
  type QuizQuestion,
  type QuizRankRow,
  type QuizState,
  type QuizSummary,
} from '@meetdo/shared';
import type { AppContext } from '../context';
import { quizAnswers, quizPlayers, quizQuestions, quizzes } from '../db/schema';
import {
  ANSWER_GRACE_MS,
  acceptsAnswer,
  answerPoints,
  nicknameKey,
  standings,
  type Standing,
} from '../domain/quiz';
import { setActiveItem } from '../events/service';
import { newId } from '../lib/crypto';
import { noteActivity } from '../realtime/activity';

type QuizRow = typeof quizzes.$inferSelect;
type QuestionRow = typeof quizQuestions.$inferSelect;

export class QuizError extends Error {
  constructor(
    message: string,
    readonly status = 400,
  ) {
    super(message);
  }
}

const LIVE: QuizState[] = ['lobby', 'question', 'reveal', 'leaderboard'];
const MAX_PLAYERS = 2000;
const TOP = 10;

// ---------- reads ----------

export const getQuiz = (ctx: AppContext, quizId: string) =>
  ctx.db.select().from(quizzes).where(eq(quizzes.id, quizId)).get();

const questionsOf = (ctx: AppContext, quizId: string) =>
  ctx.db
    .select()
    .from(quizQuestions)
    .where(eq(quizQuestions.quizId, quizId))
    .orderBy(asc(quizQuestions.position))
    .all();

const playersOf = (ctx: AppContext, quizId: string) =>
  ctx.db
    .select()
    .from(quizPlayers)
    .where(eq(quizPlayers.quizId, quizId))
    .orderBy(sql`rowid`)
    .all();

const toQuestion = (q: QuestionRow): QuizQuestion => ({
  text: q.text,
  options: JSON.parse(q.options) as string[],
  correctIndex: q.correctIndex,
  timeLimitS: q.timeLimitS,
  multiplier: q.multiplier,
});

const endsAt = (quiz: QuizRow, q: QuestionRow) =>
  (quiz.questionStartedAt ?? 0) + q.timeLimitS * 1000;

export function listQuizzes(ctx: AppContext, eventId: string): QuizSummary[] {
  const rows = ctx.db
    .select()
    .from(quizzes)
    .where(eq(quizzes.eventId, eventId))
    .orderBy(asc(quizzes.createdAt))
    .all();
  if (!rows.length) return [];
  const counts = new Map(
    ctx.db
      .select({ quizId: quizQuestions.quizId, n: count() })
      .from(quizQuestions)
      .where(
        inArray(
          quizQuestions.quizId,
          rows.map((r) => r.id),
        ),
      )
      .groupBy(quizQuestions.quizId)
      .all()
      .map((c) => [c.quizId, c.n]),
  );
  return rows.map((r) => ({
    id: r.id,
    title: r.title,
    state: r.state,
    questionCount: counts.get(r.id) ?? 0,
  }));
}

export function quizDetail(ctx: AppContext, quizId: string): QuizDetail {
  const quiz = getQuiz(ctx, quizId);
  if (!quiz) throw new QuizError('Quiz not found', 404);
  const questions = questionsOf(ctx, quizId).map(toQuestion);
  return {
    id: quiz.id,
    title: quiz.title,
    state: quiz.state,
    questionCount: questions.length,
    questions,
  };
}

const liveQuiz = (ctx: AppContext, eventId: string) =>
  ctx.db
    .select()
    .from(quizzes)
    .where(and(eq(quizzes.eventId, eventId), inArray(quizzes.state, LIVE)))
    .get();

/** The quiz the room should see: the one asked for, else the running one, else the one on the presenter screen. */
export function publicQuizFor(
  ctx: AppContext,
  eventId: string,
  activeItem: ActiveItem,
  quizId?: string,
): QuizRow | undefined {
  const id =
    quizId ??
    (liveQuiz(ctx, eventId)?.id || (activeItem?.module === 'quiz' ? activeItem.id : undefined));
  const quiz = id ? getQuiz(ctx, id) : undefined;
  return quiz?.eventId === eventId ? settle(ctx, quiz) : undefined;
}

/** Index of the last question whose answers are revealed. */
const settledUpTo = (quiz: QuizRow) =>
  quiz.state === 'reveal' || quiz.state === 'leaderboard' || quiz.state === 'finished'
    ? quiz.currentIndex
    : quiz.currentIndex - 1;

// Answers to revealed questions never change and players only join, so standings are cached per (revealed index, player count).
const standingsCache = new Map<string, { key: string; rows: Standing[] }>();

function ranked(ctx: AppContext, quizId: string, upTo: number): Standing[] {
  const players = playersOf(ctx, quizId);
  const key = `${upTo}:${players.length}`;
  const hit = standingsCache.get(`${quizId}:${upTo}`);
  if (hit?.key === key) return hit.rows;
  const questions = questionsOf(ctx, quizId).slice(0, Math.max(0, upTo + 1));
  const answers = questions.length
    ? ctx.db
        .select()
        .from(quizAnswers)
        .where(
          inArray(
            quizAnswers.questionId,
            questions.map((q) => q.id),
          ),
        )
        .all()
    : [];
  const rows = standings({
    players: players.map((p) => ({ id: p.deviceId, nickname: p.nickname })),
    questions: questions.map((q) => ({ id: q.id, limitMs: q.timeLimitS * 1000 })),
    answers: answers.map((a) => ({
      playerId: a.deviceId,
      questionId: a.questionId,
      points: a.points,
      elapsedMs: a.elapsedMs,
    })),
  });
  standingsCache.set(`${quizId}:${upTo}`, { key, rows });
  return rows;
}

const toRank = (s: Standing): QuizRankRow => ({
  rank: s.rank,
  nickname: s.nickname,
  score: s.score,
});

export function publicView(ctx: AppContext, quiz: QuizRow): QuizPublic {
  const questions = questionsOf(ctx, quiz.id);
  const players = playersOf(ctx, quiz.id);
  const view: QuizPublic = {
    id: quiz.id,
    title: quiz.title,
    state: quiz.state,
    now: ctx.now(),
    index: quiz.currentIndex,
    questionCount: questions.length,
    playerCount: players.length,
  };
  if (quiz.state === 'lobby') view.players = players.slice(-60).map((p) => p.nickname);
  const q = questions[quiz.currentIndex];
  if (q && (quiz.state === 'question' || quiz.state === 'reveal' || quiz.state === 'leaderboard')) {
    const options = JSON.parse(q.options) as string[];
    view.question = {
      text: q.text,
      options,
      timeLimitS: q.timeLimitS,
      multiplier: q.multiplier,
      endsAt: endsAt(quiz, q),
    };
    const answers = ctx.db
      .select({ option: quizAnswers.option })
      .from(quizAnswers)
      .where(eq(quizAnswers.questionId, q.id))
      .all();
    view.answered = answers.length;
    if (quiz.state !== 'question') {
      const counts = options.map(() => 0);
      for (const a of answers) if (a.option < counts.length) counts[a.option]!++;
      view.reveal = { correctIndex: q.correctIndex, counts };
    }
  }
  if (quiz.state === 'leaderboard') {
    view.leaderboard = {
      previous: ranked(ctx, quiz.id, quiz.currentIndex - 1)
        .slice(0, TOP)
        .map(toRank),
      current: ranked(ctx, quiz.id, quiz.currentIndex).slice(0, TOP).map(toRank),
    };
  }
  if (quiz.state === 'finished')
    view.final = ranked(ctx, quiz.id, quiz.currentIndex).slice(0, 200).map(toRank);
  return view;
}

export function playerView(ctx: AppContext, quiz: QuizRow, deviceId: string): QuizMe | null {
  const player = ctx.db
    .select()
    .from(quizPlayers)
    .where(and(eq(quizPlayers.quizId, quiz.id), eq(quizPlayers.deviceId, deviceId)))
    .get();
  if (!player) return null;
  const upTo = settledUpTo(quiz);
  const mine = ranked(ctx, quiz.id, upTo).find((s) => s.id === deviceId);
  let answer: QuizMe['answer'] = null;
  const q =
    quiz.state === 'question' || quiz.state === 'reveal' || quiz.state === 'leaderboard'
      ? questionsOf(ctx, quiz.id)[quiz.currentIndex]
      : undefined;
  if (q) {
    const a = ctx.db
      .select()
      .from(quizAnswers)
      .where(and(eq(quizAnswers.questionId, q.id), eq(quizAnswers.deviceId, deviceId)))
      .get();
    const revealed = upTo >= quiz.currentIndex;
    if (a)
      answer = {
        option: a.option,
        points: revealed ? a.points : null,
        correct: revealed ? a.option === q.correctIndex : null,
      };
  }
  return { nickname: player.nickname, score: mine?.score ?? 0, rank: mine?.rank ?? 0, answer };
}

// ---------- live updates ----------

const pending = new Map<string, ReturnType<typeof setTimeout>>();

/** Pushes the public state to the room. Joins and answers are batched; state changes go out at once. */
export function publish(ctx: AppContext, quizId: string, immediate = false): void {
  const send = () => {
    pending.delete(quizId);
    const quiz = getQuiz(ctx, quizId);
    if (quiz) ctx.bus.toEvent(quiz.eventId, 'quiz:state', publicView(ctx, quiz));
  };
  if (immediate) {
    clearTimeout(pending.get(quizId));
    send();
    return;
  }
  if (!pending.has(quizId)) pending.set(quizId, setTimeout(send, 400));
}

const publishList = (ctx: AppContext, eventId: string) =>
  ctx.bus.toStaff(eventId, 'quiz:list', listQuizzes(ctx, eventId));

// ---------- the clock ----------

const timers = new Map<string, ReturnType<typeof setTimeout>>();

function clearTimer(quizId: string) {
  clearTimeout(timers.get(quizId));
  timers.delete(quizId);
}

/** Locks the question once its time (plus grace) is up. */
function scheduleTimeUp(ctx: AppContext, quiz: QuizRow, q: QuestionRow) {
  clearTimer(quiz.id);
  const delay = Math.max(0, endsAt(quiz, q) + ANSWER_GRACE_MS - ctx.now()) + 10;
  const t = setTimeout(() => {
    timers.delete(quiz.id);
    const current = getQuiz(ctx, quiz.id);
    if (current) settle(ctx, current);
  }, delay);
  t.unref?.();
  timers.set(quiz.id, t);
}

/** If the current question's time is up, reveal it. The server is the clock; this also covers restarts. */
export function settle(ctx: AppContext, quiz: QuizRow): QuizRow {
  if (quiz.state !== 'question') return quiz;
  const q = questionsOf(ctx, quiz.id)[quiz.currentIndex];
  if (q && ctx.now() <= endsAt(quiz, q) + ANSWER_GRACE_MS) return quiz;
  return transition(ctx, quiz, { state: 'reveal' });
}

/** Re-arms time-up for questions that were running when the server stopped. */
export function resumeTimers(ctx: AppContext): void {
  for (const quiz of ctx.db.select().from(quizzes).where(eq(quizzes.state, 'question')).all()) {
    const q = questionsOf(ctx, quiz.id)[quiz.currentIndex];
    if (q) scheduleTimeUp(ctx, quiz, q);
    else settle(ctx, quiz);
  }
}

function transition(ctx: AppContext, quiz: QuizRow, patch: Partial<QuizRow>): QuizRow {
  ctx.db.update(quizzes).set(patch).where(eq(quizzes.id, quiz.id)).run();
  const next = { ...quiz, ...patch };
  if (next.state !== 'question') clearTimer(quiz.id);
  publish(ctx, quiz.id, true);
  if (patch.state && patch.state !== quiz.state) publishList(ctx, quiz.eventId);
  return next;
}

// ---------- staff: building ----------

export function createQuiz(ctx: AppContext, eventId: string, title: string): QuizSummary {
  const row = { id: newId(), eventId, title: title.trim() || 'Quiz', createdAt: ctx.now() };
  ctx.db.insert(quizzes).values(row).run();
  publishList(ctx, eventId);
  return { id: row.id, title: row.title, state: 'draft', questionCount: 0 };
}

export function saveQuiz(
  ctx: AppContext,
  quizId: string,
  input: { title: string; questions: QuizQuestion[] },
): QuizDetail {
  const quiz = getQuiz(ctx, quizId);
  if (!quiz) throw new QuizError('Quiz not found', 404);
  if (quiz.state !== 'draft')
    throw new QuizError('This quiz has started. Reset it to edit the questions.', 409);
  ctx.db.transaction((tx) => {
    tx.update(quizzes).set({ title: input.title }).where(eq(quizzes.id, quizId)).run();
    tx.delete(quizQuestions).where(eq(quizQuestions.quizId, quizId)).run();
    input.questions.forEach((q, position) =>
      tx
        .insert(quizQuestions)
        .values({
          id: newId(),
          quizId,
          text: q.text,
          options: JSON.stringify(q.options),
          correctIndex: q.correctIndex,
          timeLimitS: q.timeLimitS,
          multiplier: q.multiplier,
          position,
        })
        .run(),
    );
  });
  publishList(ctx, quiz.eventId);
  return quizDetail(ctx, quizId);
}

export function deleteQuiz(ctx: AppContext, quizId: string): void {
  const quiz = getQuiz(ctx, quizId);
  if (!quiz) throw new QuizError('Quiz not found', 404);
  if (LIVE.includes(quiz.state)) throw new QuizError('Finish the quiz before deleting it.', 409);
  ctx.db.delete(quizzes).where(eq(quizzes.id, quizId)).run();
  clearTimer(quizId);
  publishList(ctx, quiz.eventId);
}

// ---------- staff: hosting ----------

const notNow = () => new QuizError('That step is not available right now.', 409);

export function control(ctx: AppContext, quizId: string, action: QuizAction): QuizRow {
  const found = getQuiz(ctx, quizId);
  if (!found) throw new QuizError('Quiz not found', 404);
  const quiz = settle(ctx, found);
  const questions = questionsOf(ctx, quizId);

  switch (action) {
    case 'lobby': {
      if (quiz.state !== 'draft') throw notNow();
      if (!questions.length) throw new QuizError('Add at least one question first.');
      const other = liveQuiz(ctx, quiz.eventId);
      if (other) throw new QuizError(`“${other.title}” is still running. Finish it first.`, 409);
      const next = transition(ctx, quiz, {
        state: 'lobby',
        currentIndex: -1,
        questionStartedAt: null,
      });
      setActiveItem(ctx, quiz.eventId, { module: 'quiz', id: quiz.id });
      return next;
    }
    case 'next': {
      if (quiz.state !== 'lobby' && quiz.state !== 'reveal' && quiz.state !== 'leaderboard')
        throw notNow();
      const index = quiz.currentIndex + 1;
      const q = questions[index];
      if (!q)
        throw new QuizError('That was the last question. Finish the quiz to show the podium.', 409);
      const next = transition(ctx, quiz, {
        state: 'question',
        currentIndex: index,
        questionStartedAt: ctx.now(),
      });
      scheduleTimeUp(ctx, next, q);
      return next;
    }
    case 'end':
      if (quiz.state === 'reveal' && found.state === 'question') return quiz; // time ran out as the host pressed
      if (quiz.state !== 'question') throw notNow();
      return transition(ctx, quiz, { state: 'reveal' });
    case 'leaderboard':
      if (quiz.state !== 'reveal') throw notNow();
      return transition(ctx, quiz, { state: 'leaderboard' });
    case 'finish':
      if (!LIVE.includes(quiz.state)) throw notNow();
      return transition(ctx, quiz, { state: 'finished' });
    case 'reset': {
      if (quiz.state === 'draft') return quiz;
      ctx.db.transaction((tx) => {
        tx.delete(quizPlayers).where(eq(quizPlayers.quizId, quizId)).run();
        const ids = questions.map((q) => q.id);
        if (ids.length) tx.delete(quizAnswers).where(inArray(quizAnswers.questionId, ids)).run();
      });
      for (const k of standingsCache.keys())
        if (k.startsWith(`${quizId}:`)) standingsCache.delete(k);
      return transition(ctx, quiz, { state: 'draft', currentIndex: -1, questionStartedAt: null });
    }
  }
}

// ---------- players ----------

export function join(
  ctx: AppContext,
  quizId: string,
  deviceId: string,
  rawNickname: string,
): QuizMe {
  const quiz = getQuiz(ctx, quizId);
  if (!quiz || !LIVE.includes(quiz.state)) throw new QuizError('This quiz is not open to join.');
  const existing = playerView(ctx, quiz, deviceId);
  if (existing) return existing;
  const parsed = nicknameSchema.safeParse(rawNickname);
  if (!parsed.success) throw new QuizError(parsed.error.issues[0]?.message ?? 'Pick a nickname.');
  const nickname = parsed.data;
  const players = playersOf(ctx, quizId);
  if (players.length >= MAX_PLAYERS) throw new QuizError('This quiz is full.');
  const key = nicknameKey(nickname);
  if (players.some((p) => nicknameKey(p.nickname) === key))
    throw new QuizError(`Someone already took “${nickname}”. Try another nickname.`, 409);
  ctx.db.insert(quizPlayers).values({ quizId, deviceId, nickname }).run();
  publish(ctx, quizId);
  return playerView(ctx, quiz, deviceId)!;
}

export function answer(
  ctx: AppContext,
  quizId: string,
  deviceId: string,
  index: number,
  option: number,
): void {
  const found = getQuiz(ctx, quizId);
  if (!found) throw new QuizError('Quiz not found', 404);
  const quiz = settle(ctx, found);
  if (quiz.state !== 'question' || quiz.currentIndex !== index)
    throw new QuizError('Time is up for this question.', 409);
  const player = ctx.db
    .select({ deviceId: quizPlayers.deviceId })
    .from(quizPlayers)
    .where(and(eq(quizPlayers.quizId, quizId), eq(quizPlayers.deviceId, deviceId)))
    .get();
  if (!player) throw new QuizError('Join the quiz first.');
  const q = questionsOf(ctx, quizId)[index]!;
  const options = JSON.parse(q.options) as string[];
  if (!Number.isInteger(option) || option < 0 || option >= options.length)
    throw new QuizError('Pick one of the options.');
  const now = ctx.now();
  const startedAt = quiz.questionStartedAt ?? now;
  const limitMs = q.timeLimitS * 1000;
  if (!acceptsAnswer(startedAt, limitMs, now))
    throw new QuizError('Time is up for this question.', 409);
  const elapsedMs = now - startedAt;
  const points = answerPoints({
    correct: option === q.correctIndex,
    elapsedMs,
    limitMs,
    multiplier: q.multiplier,
  });
  const res = ctx.db
    .insert(quizAnswers)
    .values({ questionId: q.id, deviceId, option, answeredAt: now, elapsedMs, points })
    .onConflictDoNothing()
    .run();
  if (!res.changes) throw new QuizError('Your answer is already locked in.', 409);
  publish(ctx, quizId);
  noteActivity(ctx, quiz.eventId, 'quiz');
}
