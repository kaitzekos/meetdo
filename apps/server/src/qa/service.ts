import { and, asc, count, eq } from 'drizzle-orm';
import type { Question, QuestionStatus } from '@meetdo/shared';
import type { AppContext } from '../context';
import { questionVotes, questions, replies } from '../db/schema';
import { getEvent, readActiveItem, readSettings, setActiveItem } from '../events/service';
import type { RawMessage } from '../ingest/service';
import { newId } from '../lib/crypto';
import { openRoundFor } from '../nominations/service';
import { noteActivity } from '../realtime/activity';

export const QUESTION_MAX = 500;
const NAME_MAX = 80;

type EventRow = NonNullable<ReturnType<typeof getEvent>>;

export class QaError extends Error {
  constructor(
    message: string,
    readonly status = 400,
  ) {
    super(message);
  }
}

/** Live and answered questions are public; pending and dismissed ones only staff see. */
export const isPublic = (q: Question) => q.status === 'live' || q.status === 'answered';

// ---------- reads ----------

const getQuestion = (ctx: AppContext, id: string) =>
  ctx.db.select().from(questions).where(eq(questions.id, id)).get();

export function questionOrThrow(ctx: AppContext, id: string) {
  const q = getQuestion(ctx, id);
  if (!q) throw new QaError('Question not found', 404);
  return q;
}

/** Every question of the event, oldest first, with its vote count and host reply. */
export function listQuestions(ctx: AppContext, eventId: string): Question[] {
  const rows = ctx.db
    .select()
    .from(questions)
    .where(eq(questions.eventId, eventId))
    .orderBy(asc(questions.createdAt))
    .all();
  if (!rows.length) return [];
  const votes = new Map(
    ctx.db
      .select({ questionId: questionVotes.questionId, n: count() })
      .from(questionVotes)
      .innerJoin(questions, eq(questions.id, questionVotes.questionId))
      .where(eq(questions.eventId, eventId))
      .groupBy(questionVotes.questionId)
      .all()
      .map((v) => [v.questionId, v.n]),
  );
  const reply = new Map(
    ctx.db
      .select({ questionId: replies.questionId, text: replies.text })
      .from(replies)
      .innerJoin(questions, eq(questions.id, replies.questionId))
      .where(eq(questions.eventId, eventId))
      .orderBy(asc(replies.createdAt))
      .all()
      .map((r) => [r.questionId, r.text]),
  );
  return rows.map((r) => ({
    id: r.id,
    text: r.text,
    authorName: r.authorName,
    status: r.status,
    pinned: r.pinned,
    source: r.source,
    createdAt: r.createdAt,
    votes: votes.get(r.id) ?? 0,
    reply: reply.get(r.id) ?? null,
  }));
}

/** Ids of the questions this device has upvoted in the event. */
export function votedBy(ctx: AppContext, eventId: string, deviceId: string): string[] {
  return ctx.db
    .select({ id: questionVotes.questionId })
    .from(questionVotes)
    .innerJoin(questions, eq(questions.id, questionVotes.questionId))
    .where(and(eq(questions.eventId, eventId), eq(questionVotes.deviceId, deviceId)))
    .all()
    .map((v) => v.id);
}

// ---------- live updates (debounced so a burst of votes becomes one push) ----------

const pending = new Map<string, ReturnType<typeof setTimeout>>();

export function publish(ctx: AppContext, eventId: string, immediate = false): void {
  const send = () => {
    pending.delete(eventId);
    const all = listQuestions(ctx, eventId);
    ctx.bus.toStaff(eventId, 'qa:all', all);
    ctx.bus.toEvent(eventId, 'qa:public', all.filter(isPublic));
  };
  if (immediate) {
    clearTimeout(pending.get(eventId));
    send();
    return;
  }
  if (!pending.has(eventId)) pending.set(eventId, setTimeout(send, 150));
}

// ---------- writes ----------

export function createQuestion(
  ctx: AppContext,
  eventId: string,
  input: { text: string; authorName?: string | null; deviceId: string; source: string },
): Question {
  const event = getEvent(ctx, eventId);
  if (!event) throw new QaError('Event not found', 404);
  const text = input.text.trim().slice(0, QUESTION_MAX);
  if (!text) throw new QaError('Type a question first.');
  const row = {
    id: newId(),
    eventId,
    deviceId: input.deviceId,
    authorName: input.authorName?.trim().slice(0, NAME_MAX) || null,
    text,
    status: (readSettings(event).qaModeration ? 'pending' : 'live') as QuestionStatus,
    pinned: false,
    source: input.source,
    createdAt: ctx.now(),
  };
  ctx.db.insert(questions).values(row).run();
  publish(ctx, eventId, true);
  noteActivity(ctx, eventId, 'qa');
  return { ...row, votes: 0, reply: null };
}

/** Approve (live), mark answered, dismiss (hidden) or send back to the queue. Only public questions stay starred. */
export function setQuestionStatus(
  ctx: AppContext,
  questionId: string,
  status: QuestionStatus,
): void {
  const q = questionOrThrow(ctx, questionId);
  const keepPin = status === 'live' || status === 'answered';
  ctx.db
    .update(questions)
    .set({ status, pinned: keepPin && q.pinned })
    .where(eq(questions.id, questionId))
    .run();
  publish(ctx, q.eventId, true);
}

/** Stars one question per event and puts it on the presenter screen; unstarring takes it off. */
export function starQuestion(ctx: AppContext, questionId: string, starred: boolean): void {
  const q = questionOrThrow(ctx, questionId);
  if (starred && q.status !== 'live' && q.status !== 'answered')
    throw new QaError('Approve the question before you star it.', 409);
  ctx.db.transaction((tx) => {
    tx.update(questions)
      .set({ pinned: false })
      .where(and(eq(questions.eventId, q.eventId), eq(questions.pinned, true)))
      .run();
    if (starred)
      tx.update(questions).set({ pinned: true }).where(eq(questions.id, questionId)).run();
  });
  const event = getEvent(ctx, q.eventId)!;
  const active = readActiveItem(event);
  if (starred) setActiveItem(ctx, q.eventId, { module: 'qa', id: questionId });
  else if (active?.module === 'qa' && active.id === questionId) setActiveItem(ctx, q.eventId, null);
  publish(ctx, q.eventId, true);
}

/** One host reply per question. Empty text removes it. */
export function setReply(ctx: AppContext, questionId: string, text: string): void {
  const q = questionOrThrow(ctx, questionId);
  const body = text.trim();
  ctx.db.transaction((tx) => {
    tx.delete(replies).where(eq(replies.questionId, questionId)).run();
    if (body)
      tx.insert(replies)
        .values({ id: newId(), questionId, text: body, createdAt: ctx.now() })
        .run();
  });
  publish(ctx, q.eventId, true);
}

/** One vote per device: a second tap takes it back. Only live questions take votes. */
export function toggleVote(
  ctx: AppContext,
  eventId: string,
  questionId: string,
  deviceId: string,
): { voted: boolean; votes: number } {
  const q = getQuestion(ctx, questionId);
  if (!q || q.eventId !== eventId) throw new QaError('Question not found', 404);
  if (q.status !== 'live') throw new QaError('This question is no longer taking votes.', 409);
  const added =
    ctx.db.insert(questionVotes).values({ questionId, deviceId }).onConflictDoNothing().run()
      .changes === 1;
  if (!added)
    ctx.db
      .delete(questionVotes)
      .where(and(eq(questionVotes.questionId, questionId), eq(questionVotes.deviceId, deviceId)))
      .run();
  const votes =
    ctx.db
      .select({ n: count() })
      .from(questionVotes)
      .where(eq(questionVotes.questionId, questionId))
      .get()?.n ?? 0;
  publish(ctx, eventId);
  return { voted: added, votes };
}

// ---------- chat intake ----------

const EXPLICIT = /^q\s*:\s*/i;

/**
 * Turns a chat message into a question when chat-to-Q&A is on: "Q: ..." always, "...?" only while no
 * nominations round is open (people nominate with "Byron?"). Audience-page messages are nominations, never questions.
 */
export function questionFromChat(ctx: AppContext, event: EventRow, msg: RawMessage): boolean {
  if (msg.connector === 'meetdo' || !readSettings(event).chatToQa) return false;
  const text = msg.text.trim();
  const explicit = EXPLICIT.exec(text);
  let body: string;
  if (explicit) body = text.slice(explicit[0].length).trim();
  else if (text.endsWith('?') && !openRoundFor(ctx, event.id)) body = text;
  else return false;
  if (!/[\p{L}\p{N}]/u.test(body)) return false;
  createQuestion(ctx, event.id, {
    text: body,
    authorName: msg.senderName,
    deviceId: msg.senderKey,
    source: msg.connector,
  });
  return true;
}
