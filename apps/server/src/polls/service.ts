import { and, asc, eq, inArray, ne } from 'drizzle-orm';
import {
  MAX_POLL_OPTIONS,
  MAX_WORDS_PER_DEVICE,
  type PollAnswer,
  type PollResults,
  type PollSummary,
  type PollType,
} from '@meetdo/shared';
import type { AppContext } from '../context';
import { pollResponses, polls } from '../db/schema';
import {
  normalizeWord,
  parseChatChoice,
  tallyChoices,
  tallyRatings,
  tallyWords,
} from '../domain/polls';
import { getEvent, readActiveItem, readSettings, setActiveItem } from '../events/service';
import type { RawMessage } from '../ingest/service';
import { newId } from '../lib/crypto';
import { noteActivity } from '../realtime/activity';

type PollRow = typeof polls.$inferSelect;
type ResponseRow = typeof pollResponses.$inferSelect;
type EventRow = NonNullable<ReturnType<typeof getEvent>>;

export class PollError extends Error {
  constructor(
    message: string,
    readonly status = 400,
  ) {
    super(message);
  }
}

const MAX_TEXT = 500;
const MAX_LISTED_TEXTS = 300;
const MAX_LISTED_WORDS = 80;

const parse = <T>(json: string, fallback: T): T => {
  try {
    return JSON.parse(json) as T;
  } catch {
    return fallback;
  }
};

// ---------- reads ----------

export const getPoll = (ctx: AppContext, pollId: string) =>
  ctx.db.select().from(polls).where(eq(polls.id, pollId)).get();

const pollRows = (ctx: AppContext, eventId: string) =>
  ctx.db
    .select()
    .from(polls)
    .where(eq(polls.eventId, eventId))
    .orderBy(asc(polls.position), asc(polls.createdAt))
    .all();

const responseRows = (ctx: AppContext, pollId: string) =>
  ctx.db
    .select()
    .from(pollResponses)
    .where(eq(pollResponses.pollId, pollId))
    .orderBy(asc(pollResponses.createdAt))
    .all();

export const openPollFor = (ctx: AppContext, eventId: string) =>
  ctx.db
    .select()
    .from(polls)
    .where(and(eq(polls.eventId, eventId), eq(polls.state, 'open')))
    .get();

function results(poll: PollRow, rows: ResponseRow[]): PollResults {
  switch (poll.type) {
    case 'multiple_choice':
      return {
        type: poll.type,
        counts: tallyChoices(
          rows.map((r) => parse<number[]>(r.value, [])),
          parse<string[]>(poll.options, []).length,
        ),
      };
    case 'word_cloud':
      return {
        type: poll.type,
        words: tallyWords(rows.map((r) => parse<string>(r.value, ''))).slice(0, MAX_LISTED_WORDS),
      };
    case 'rating':
      return {
        type: poll.type,
        ...tallyRatings(
          rows.map((r) => parse<number>(r.value, 0)),
          poll.scale,
        ),
      };
    case 'open_text':
      return {
        type: poll.type,
        responses: rows
          .slice(-MAX_LISTED_TEXTS)
          .reverse()
          .map((r) => ({ id: r.id, text: parse<string>(r.value, ''), hidden: r.hidden })),
      };
  }
}

/** Full summary for staff: results always, hidden open-text answers flagged. */
function summarize(ctx: AppContext, poll: PollRow): PollSummary {
  const rows = responseRows(ctx, poll.id);
  return {
    id: poll.id,
    type: poll.type,
    title: poll.title,
    options: parse<string[]>(poll.options, []),
    multiSelect: poll.multiSelect,
    scale: poll.scale,
    hideResults: poll.hideResults,
    state: poll.state,
    respondents: new Set(rows.map((r) => r.deviceId)).size,
    results: results(poll, rows),
  };
}

/** What audience screens may see: no results while hidden, no hidden answers. */
export function publicView(s: PollSummary): PollSummary {
  if (s.hideResults && s.state !== 'closed') return { ...s, results: null };
  if (s.results?.type === 'open_text')
    return {
      ...s,
      results: {
        type: 'open_text',
        responses: s.results.responses
          .filter((r) => !r.hidden)
          .map(({ id, text }) => ({ id, text })),
      },
    };
  return s;
}

export const listPolls = (ctx: AppContext, eventId: string) =>
  pollRows(ctx, eventId).map((p) => summarize(ctx, p));

export const publicPolls = (ctx: AppContext, eventId: string) =>
  pollRows(ctx, eventId)
    .filter((p) => p.state !== 'draft')
    .map((p) => publicView(summarize(ctx, p)));

function answerOf(poll: PollRow, rows: ResponseRow[]): PollAnswer {
  if (!rows.length) return {};
  switch (poll.type) {
    case 'multiple_choice':
      return { choices: parse<number[]>(rows[rows.length - 1]!.value, []) };
    case 'word_cloud':
      return { words: rows.map((r) => parse<string>(r.value, '')) };
    case 'rating':
      return { rating: parse<number>(rows[rows.length - 1]!.value, 0) };
    case 'open_text':
      return { text: parse<string>(rows[rows.length - 1]!.value, '') };
  }
}

const deviceRows = (ctx: AppContext, pollId: string, deviceId: string) =>
  ctx.db
    .select()
    .from(pollResponses)
    .where(and(eq(pollResponses.pollId, pollId), eq(pollResponses.deviceId, deviceId)))
    .orderBy(asc(pollResponses.createdAt))
    .all();

/** This device's answers to the event's visible polls, keyed by poll id. */
export function answersFor(
  ctx: AppContext,
  eventId: string,
  deviceId: string,
): Record<string, PollAnswer> {
  const visible = pollRows(ctx, eventId).filter((p) => p.state !== 'draft');
  if (!visible.length) return {};
  const rows = ctx.db
    .select()
    .from(pollResponses)
    .where(
      and(
        eq(pollResponses.deviceId, deviceId),
        inArray(
          pollResponses.pollId,
          visible.map((p) => p.id),
        ),
      ),
    )
    .orderBy(asc(pollResponses.createdAt))
    .all();
  const out: Record<string, PollAnswer> = {};
  for (const p of visible) {
    const mine = rows.filter((r) => r.pollId === p.id);
    if (mine.length) out[p.id] = answerOf(p, mine);
  }
  return out;
}

// ---------- live updates (debounced so bursts of votes become one push) ----------

const pending = new Map<string, { timer: ReturnType<typeof setTimeout>; dirty: Set<string> }>();

/** Sends staff the full list and the audience every changed poll. */
export function publish(
  ctx: AppContext,
  eventId: string,
  pollId: string | null,
  immediate = false,
): void {
  const entry = pending.get(eventId) ?? {
    timer: undefined as unknown as ReturnType<typeof setTimeout>,
    dirty: new Set<string>(),
  };
  if (pollId) entry.dirty.add(pollId);
  const send = () => {
    pending.delete(eventId);
    const list = listPolls(ctx, eventId);
    ctx.bus.toStaff(eventId, 'polls:list', list);
    for (const id of entry.dirty) {
      const s = list.find((p) => p.id === id);
      if (s && s.state !== 'draft') ctx.bus.toEvent(eventId, 'polls:poll', publicView(s));
    }
  };
  if (immediate) {
    if (pending.has(eventId)) clearTimeout(entry.timer);
    send();
    return;
  }
  if (!pending.has(eventId)) {
    entry.timer = setTimeout(send, 150);
    pending.set(eventId, entry);
  }
}

// ---------- staff actions ----------

export interface PollInput {
  type: PollType;
  title: string;
  options?: string[];
  multiSelect?: boolean;
  scale?: number;
  hideResults?: boolean;
}

function cleanOptions(type: PollType, options: string[] | undefined): string[] {
  if (type !== 'multiple_choice') return [];
  const list = (options ?? []).map((o) => o.trim()).filter(Boolean);
  if (list.length < 2) throw new PollError('Add at least two options.');
  if (list.length > MAX_POLL_OPTIONS)
    throw new PollError(`Use at most ${MAX_POLL_OPTIONS} options.`);
  return list;
}

export function createPoll(ctx: AppContext, eventId: string, input: PollInput): PollSummary {
  const row: PollRow = {
    id: newId(),
    eventId,
    type: input.type,
    title: input.title.trim(),
    options: JSON.stringify(cleanOptions(input.type, input.options)),
    multiSelect: input.type === 'multiple_choice' && Boolean(input.multiSelect),
    scale: input.scale === 10 ? 10 : 5,
    hideResults: Boolean(input.hideResults),
    openedAt: null,
    state: 'draft',
    position: pollRows(ctx, eventId).length,
    createdAt: ctx.now(),
  };
  if (!row.title) throw new PollError('Write the question first.');
  ctx.db.insert(polls).values(row).run();
  publish(ctx, eventId, null, true);
  return summarize(ctx, row);
}

function requirePoll(ctx: AppContext, pollId: string): PollRow {
  const poll = getPoll(ctx, pollId);
  if (!poll) throw new PollError('Poll not found', 404);
  return poll;
}

export function updatePoll(
  ctx: AppContext,
  pollId: string,
  patch: Partial<PollInput>,
): PollSummary {
  const poll = requirePoll(ctx, pollId);
  const type = patch.type ?? poll.type;
  const options =
    patch.options !== undefined || patch.type !== undefined
      ? cleanOptions(type, patch.options ?? parse<string[]>(poll.options, []))
      : parse<string[]>(poll.options, []);
  const next = {
    type,
    title: patch.title !== undefined ? patch.title.trim() : poll.title,
    options: JSON.stringify(options),
    multiSelect: type === 'multiple_choice' && (patch.multiSelect ?? poll.multiSelect),
    scale: patch.scale !== undefined ? (patch.scale === 10 ? 10 : 5) : poll.scale,
    hideResults: patch.hideResults ?? poll.hideResults,
  };
  if (!next.title) throw new PollError('Write the question first.');
  const shapeChanged =
    next.type !== poll.type ||
    next.multiSelect !== poll.multiSelect ||
    next.scale !== poll.scale ||
    options.length !== parse<string[]>(poll.options, []).length;
  if (shapeChanged && responseRows(ctx, pollId).length)
    throw new PollError(
      'This poll already has answers. Reset the results before changing the type, scale or number of options.',
      409,
    );
  ctx.db.update(polls).set(next).where(eq(polls.id, pollId)).run();
  publish(ctx, poll.eventId, pollId, true);
  return summarize(ctx, requirePoll(ctx, pollId));
}

/** Opening a poll closes any other open poll in the event (one question at a time) and puts it on the presenter screen. */
export function setPollState(
  ctx: AppContext,
  pollId: string,
  state: 'open' | 'closed',
): PollSummary {
  const poll = requirePoll(ctx, pollId);
  if (state === 'open') {
    const others = ctx.db
      .select({ id: polls.id })
      .from(polls)
      .where(and(eq(polls.eventId, poll.eventId), eq(polls.state, 'open'), ne(polls.id, pollId)))
      .all();
    ctx.db.transaction((tx) => {
      for (const o of others)
        tx.update(polls).set({ state: 'closed' }).where(eq(polls.id, o.id)).run();
      tx.update(polls)
        .set({ state: 'open', openedAt: ctx.now() })
        .where(eq(polls.id, pollId))
        .run();
    });
    for (const o of others) publish(ctx, poll.eventId, o.id);
  } else {
    ctx.db.update(polls).set({ state: 'closed' }).where(eq(polls.id, pollId)).run();
  }
  publish(ctx, poll.eventId, pollId, true);
  if (state === 'open') setActiveItem(ctx, poll.eventId, { module: 'polls', id: pollId });
  return summarize(ctx, requirePoll(ctx, pollId));
}

export function resetPoll(ctx: AppContext, pollId: string): void {
  const poll = requirePoll(ctx, pollId);
  ctx.db.delete(pollResponses).where(eq(pollResponses.pollId, pollId)).run();
  ctx.bus.toEvent(poll.eventId, 'polls:reset', { id: pollId });
  publish(ctx, poll.eventId, pollId, true);
}

export function deletePoll(ctx: AppContext, pollId: string): void {
  const poll = requirePoll(ctx, pollId);
  ctx.db.delete(polls).where(eq(polls.id, pollId)).run();
  const event = getEvent(ctx, poll.eventId);
  const active = event ? readActiveItem(event) : null;
  if (active?.module === 'polls' && active.id === pollId) setActiveItem(ctx, poll.eventId, null);
  ctx.bus.toEvent(poll.eventId, 'polls:removed', { id: pollId });
  publish(ctx, poll.eventId, null, true);
}

/** Puts the listed polls first, in this order; polls not listed keep their relative order after them. */
export function reorderPolls(ctx: AppContext, eventId: string, ids: string[]): void {
  const rows = pollRows(ctx, eventId);
  const listed = ids
    .map((id) => rows.find((r) => r.id === id))
    .filter((r): r is PollRow => Boolean(r));
  const ordered = [...new Set([...listed, ...rows])];
  ctx.db.transaction((tx) => {
    ordered.forEach((r, position) =>
      tx.update(polls).set({ position }).where(eq(polls.id, r.id)).run(),
    );
  });
  publish(ctx, eventId, null, true);
}

export function setResponseHidden(
  ctx: AppContext,
  pollId: string,
  responseId: string,
  hidden: boolean,
): void {
  const poll = requirePoll(ctx, pollId);
  const res = ctx.db
    .update(pollResponses)
    .set({ hidden })
    .where(and(eq(pollResponses.id, responseId), eq(pollResponses.pollId, pollId)))
    .run();
  if (!res.changes) throw new PollError('Response not found', 404);
  publish(ctx, poll.eventId, pollId, true);
}

// ---------- answers ----------

export interface AnswerInput {
  choices?: number[];
  text?: string;
  rating?: number;
}

function replaceAnswer(
  ctx: AppContext,
  pollId: string,
  deviceId: string,
  value: unknown,
  at: number,
): void {
  ctx.db.transaction((tx) => {
    tx.delete(pollResponses)
      .where(and(eq(pollResponses.pollId, pollId), eq(pollResponses.deviceId, deviceId)))
      .run();
    tx.insert(pollResponses)
      .values({ id: newId(), pollId, deviceId, value: JSON.stringify(value), createdAt: at })
      .run();
  });
}

/**
 * Records one device's answer to an open poll. Choice, rating and open text replace the device's
 * previous answer; word clouds collect up to three different words per device.
 */
export function respond(
  ctx: AppContext,
  pollId: string,
  deviceId: string,
  input: AnswerInput,
): PollAnswer {
  const poll = requirePoll(ctx, pollId);
  if (poll.state !== 'open') throw new PollError('This poll is closed.', 409);
  const now = ctx.now();

  switch (poll.type) {
    case 'multiple_choice': {
      const count = parse<string[]>(poll.options, []).length;
      const choices = [...new Set(input.choices ?? [])].sort((a, b) => a - b);
      if (!choices.length) throw new PollError('Pick an option first.');
      if (choices.some((c) => !Number.isInteger(c) || c < 0 || c >= count))
        throw new PollError('That option is not on this poll.');
      if (!poll.multiSelect && choices.length > 1) throw new PollError('Pick one option.');
      replaceAnswer(ctx, pollId, deviceId, choices, now);
      break;
    }
    case 'rating': {
      const r = input.rating;
      if (r === undefined || !Number.isInteger(r) || r < 1 || r > poll.scale)
        throw new PollError(`Pick a score from 1 to ${poll.scale}.`);
      replaceAnswer(ctx, pollId, deviceId, r, now);
      break;
    }
    case 'word_cloud': {
      const w = normalizeWord(input.text ?? '');
      if (!w) throw new PollError('Type a word first.');
      const mine = deviceRows(ctx, pollId, deviceId);
      if (mine.some((r) => normalizeWord(parse<string>(r.value, ''))?.key === w.key)) break;
      if (mine.length >= MAX_WORDS_PER_DEVICE)
        throw new PollError(
          `You have sent ${MAX_WORDS_PER_DEVICE} words, the most for this poll.`,
          409,
        );
      ctx.db
        .insert(pollResponses)
        .values({ id: newId(), pollId, deviceId, value: JSON.stringify(w.display), createdAt: now })
        .run();
      break;
    }
    case 'open_text': {
      const text = (input.text ?? '').trim().slice(0, MAX_TEXT);
      if (!text) throw new PollError('Write an answer first.');
      const existing = deviceRows(ctx, pollId, deviceId)[0];
      // Editing keeps the row, so an answer staff hid stays hidden.
      if (existing)
        ctx.db
          .update(pollResponses)
          .set({ value: JSON.stringify(text), createdAt: now })
          .where(eq(pollResponses.id, existing.id))
          .run();
      else
        ctx.db
          .insert(pollResponses)
          .values({ id: newId(), pollId, deviceId, value: JSON.stringify(text), createdAt: now })
          .run();
      break;
    }
  }
  publish(ctx, poll.eventId, pollId);
  noteActivity(ctx, poll.eventId, 'polls');
  return answerOf(poll, deviceRows(ctx, pollId, deviceId));
}

/**
 * Chat ingest: with chat-to-polls on and a multiple-choice poll open, a message that is just an option
 * letter or number votes for that option. The sender's latest vote counts. Returns true when consumed.
 */
export function voteFromChat(ctx: AppContext, event: EventRow, msg: RawMessage): boolean {
  if (msg.connector === 'meetdo' || msg.text.length > 12) return false;
  if (!readSettings(event).chatToPolls) return false;
  const poll = openPollFor(ctx, event.id);
  if (!poll || poll.type !== 'multiple_choice') return false;
  // Replays and pasted logs can carry votes meant for an earlier question.
  if (poll.openedAt !== null && msg.sentAt < poll.openedAt - 5_000) return false;
  const index = parseChatChoice(msg.text, parse<string[]>(poll.options, []).length);
  if (index === null) return false;
  const deviceId = `chat:${msg.senderKey}`;
  const latest = deviceRows(ctx, poll.id, deviceId).at(-1);
  if (latest && latest.createdAt > msg.sentAt) return true;
  replaceAnswer(ctx, poll.id, deviceId, [index], msg.sentAt);
  publish(ctx, event.id, poll.id);
  noteActivity(ctx, event.id, 'polls');
  return true;
}
