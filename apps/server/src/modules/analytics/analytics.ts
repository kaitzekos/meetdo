import { and, asc, count, eq, inArray } from 'drizzle-orm';
import type { ChatAnalytics, EventAnalytics, MessageSeries, RoundAnalytics, RoundState } from '@meetdo/shared';
import type { AppContext } from '../../context';
import {
  events,
  nominationRounds,
  nominees,
  pollResponses,
  polls,
  questions,
  questionVotes,
  quizPlayers,
  quizzes,
  rawMessages,
  submissions,
} from '../../db/schema';
import { tallyBallots } from '../../domain/ballots';

const MINUTE = 60_000;

// ---------- pure aggregation ----------

/** Counts timestamps into per-minute buckets, widening buckets so there are at most `maxBars`. */
export function bucketMessages(times: number[], maxBars = 120): MessageSeries {
  if (!times.length) return { start: null, bucketMinutes: 1, counts: [] };
  let min = Infinity;
  let max = -Infinity;
  for (const t of times) {
    if (t < min) min = t;
    if (t > max) max = t;
  }
  const start = Math.floor(min / MINUTE) * MINUTE;
  const minutes = Math.floor((max - start) / MINUTE) + 1;
  const bucketMinutes = Math.max(1, Math.ceil(minutes / maxBars));
  const width = bucketMinutes * MINUTE;
  const counts = new Array<number>(Math.ceil(minutes / bucketMinutes)).fill(0);
  for (const t of times) counts[Math.floor((t - start) / width)]!++;
  return { start, bucketMinutes, counts };
}

export interface ChatRow {
  connector: string;
  senderKey: string;
  identityStrength: 'id' | 'email' | 'name';
  sentAt: number;
}

export function chatAnalytics(rows: ChatRow[]): ChatAnalytics {
  const byConnector = new Map<string, number>();
  const senders = new Map<string, ChatRow['identityStrength']>();
  for (const r of rows) {
    byConnector.set(r.connector, (byConnector.get(r.connector) ?? 0) + 1);
    senders.set(r.senderKey, r.identityStrength);
  }
  const identity = { id: 0, email: 0, name: 0 };
  for (const strength of senders.values()) identity[strength]++;
  return {
    messages: rows.length,
    uniqueSenders: senders.size,
    byConnector: [...byConnector].map(([connector, messages]) => ({ connector, messages })).sort((a, b) => b.messages - a.messages),
    identity,
    series: bucketMessages(rows.map((r) => r.sentAt)),
  };
}

export interface SubmissionRow {
  status: string;
  nomineeId: string | null;
  decidedBy: 'rule' | 'ai' | 'operator' | 'none';
  senderKey: string;
  sentAt: number;
}

/** One round's numbers. Ballots are tallied the same way as the live leaderboard. */
export function roundAnalytics(
  round: { id: string; category: string; state: RoundState },
  subs: SubmissionRow[],
  names: Map<string, string>,
): RoundAnalytics {
  const tally = tallyBallots(subs);
  const decidedBy = { rule: 0, ai: 0, operator: 0, none: 0 };
  for (const s of subs) decidedBy[s.decidedBy]++;
  const top = [...tally.counts]
    .map(([nomineeId, n]) => ({ nomineeId, name: names.get(nomineeId) ?? '?', count: n }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))
    .slice(0, 3);
  return {
    id: round.id,
    category: round.category,
    state: round.state,
    rawSubmissions: subs.length,
    uniqueParticipants: tally.uniqueParticipants,
    validNominations: tally.validNominations,
    decidedBy,
    top,
  };
}

// ---------- reads ----------

const countOf = (row: { n: number } | undefined) => row?.n ?? 0;

export function eventAnalytics(ctx: AppContext, eventId: string): EventAnalytics | null {
  const event = ctx.db.select().from(events).where(eq(events.id, eventId)).get();
  if (!event) return null;

  const chatRows = ctx.db
    .select({
      connector: rawMessages.connector,
      senderKey: rawMessages.senderKey,
      identityStrength: rawMessages.identityStrength,
      sentAt: rawMessages.sentAt,
    })
    .from(rawMessages)
    .where(eq(rawMessages.eventId, eventId))
    .all();

  const roundRows = ctx.db
    .select()
    .from(nominationRounds)
    .where(eq(nominationRounds.eventId, eventId))
    .orderBy(asc(nominationRounds.position), asc(nominationRounds.createdAt))
    .all();
  const roundIds = roundRows.map((r) => r.id);
  const subs = roundIds.length
    ? ctx.db
        .select({
          roundId: submissions.roundId,
          status: submissions.status,
          nomineeId: submissions.nomineeId,
          decidedBy: submissions.decidedBy,
          senderKey: rawMessages.senderKey,
          sentAt: rawMessages.sentAt,
        })
        .from(submissions)
        .innerJoin(rawMessages, eq(rawMessages.id, submissions.rawMessageId))
        .where(inArray(submissions.roundId, roundIds))
        .orderBy(asc(rawMessages.sentAt))
        .all()
    : [];
  const names = new Map(
    roundIds.length
      ? ctx.db
          .select({ id: nominees.id, name: nominees.name })
          .from(nominees)
          .where(inArray(nominees.roundId, roundIds))
          .all()
          .map((n) => [n.id, n.name])
      : [],
  );

  const questionCount = countOf(ctx.db.select({ n: count() }).from(questions).where(eq(questions.eventId, eventId)).get());
  const pollCount = countOf(ctx.db.select({ n: count() }).from(polls).where(eq(polls.eventId, eventId)).get());
  const quizCount = countOf(ctx.db.select({ n: count() }).from(quizzes).where(eq(quizzes.eventId, eventId)).get());

  return {
    event: {
      id: event.id,
      code: event.code,
      title: event.title,
      createdAt: event.createdAt,
      lastActivityAt: event.lastActivityAt,
      pinned: event.pinned,
    },
    generatedAt: ctx.now(),
    chat: chatAnalytics(chatRows),
    rounds: roundRows.map((r) =>
      roundAnalytics(
        r,
        subs.filter((s) => s.roundId === r.id),
        names,
      ),
    ),
    qa: questionCount
      ? {
          questions: questionCount,
          votes: countOf(
            ctx.db
              .select({ n: count() })
              .from(questionVotes)
              .innerJoin(questions, eq(questions.id, questionVotes.questionId))
              .where(eq(questions.eventId, eventId))
              .get(),
          ),
          answered: countOf(
            ctx.db
              .select({ n: count() })
              .from(questions)
              .where(and(eq(questions.eventId, eventId), eq(questions.status, 'answered')))
              .get(),
          ),
        }
      : null,
    polls: pollCount
      ? {
          polls: pollCount,
          responses: countOf(
            ctx.db
              .select({ n: count() })
              .from(pollResponses)
              .innerJoin(polls, eq(polls.id, pollResponses.pollId))
              .where(eq(polls.eventId, eventId))
              .get(),
          ),
        }
      : null,
    quiz: quizCount
      ? {
          quizzes: quizCount,
          players: countOf(
            ctx.db
              .select({ n: count() })
              .from(quizPlayers)
              .innerJoin(quizzes, eq(quizzes.id, quizPlayers.quizId))
              .where(eq(quizzes.eventId, eventId))
              .get(),
          ),
        }
      : null,
  };
}

// ---------- export ----------

const csvCell = (v: unknown) => {
  const s = v == null ? '' : String(v);
  // Neutralise spreadsheet formulas and quote everything.
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return `"${safe.replace(/"/g, '""')}"`;
};
const csv = (rows: unknown[][]) => rows.map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n';

const iso = (ts: number | null) => (ts == null ? '' : new Date(ts).toISOString());

/** One summary CSV for the whole event: section, item, metric, value. */
export function reportCsv(a: EventAnalytics): string {
  const rows: unknown[][] = [['section', 'item', 'metric', 'value']];
  const add = (section: string, item: string, metric: string, value: unknown) => rows.push([section, item, metric, value]);

  add('event', a.event.title, 'code', a.event.code);
  add('event', a.event.title, 'created_at_iso', iso(a.event.createdAt));
  add('event', a.event.title, 'last_activity_iso', iso(a.event.lastActivityAt));
  add('event', a.event.title, 'kept', a.event.pinned ? 'yes' : 'no');
  add('event', a.event.title, 'report_generated_iso', iso(a.generatedAt));

  const { chat } = a;
  add('chat', '', 'messages', chat.messages);
  add('chat', '', 'unique_senders', chat.uniqueSenders);
  add('chat', '', 'senders_by_id', chat.identity.id);
  add('chat', '', 'senders_by_email', chat.identity.email);
  add('chat', '', 'senders_by_name_only', chat.identity.name);
  if (chat.series.start != null) {
    add('chat', '', 'first_bucket_iso', iso(chat.series.start));
    add('chat', '', 'bucket_minutes', chat.series.bucketMinutes);
    add('chat', '', 'peak_messages_per_bucket', Math.max(...chat.series.counts));
  }
  for (const c of chat.byConnector) add('chat', c.connector, 'messages', c.messages);

  for (const r of a.rounds) {
    add('nominations', r.category, 'state', r.state);
    add('nominations', r.category, 'raw_submissions', r.rawSubmissions);
    add('nominations', r.category, 'unique_participants', r.uniqueParticipants);
    add('nominations', r.category, 'valid_nominations', r.validNominations);
    add('nominations', r.category, 'decided_by_rules', r.decidedBy.rule);
    add('nominations', r.category, 'decided_by_ai', r.decidedBy.ai);
    add('nominations', r.category, 'decided_by_operator', r.decidedBy.operator);
    add('nominations', r.category, 'undecided', r.decidedBy.none);
    r.top.forEach((t, i) => add('nominations', r.category, `top_${i + 1}`, `${t.name} (${t.count})`));
  }

  if (a.qa) {
    add('qa', '', 'questions', a.qa.questions);
    add('qa', '', 'votes', a.qa.votes);
    add('qa', '', 'answered', a.qa.answered);
  }
  if (a.polls) {
    add('polls', '', 'polls', a.polls.polls);
    add('polls', '', 'responses', a.polls.responses);
  }
  if (a.quiz) {
    add('quiz', '', 'quizzes', a.quiz.quizzes);
    add('quiz', '', 'players', a.quiz.players);
  }
  return csv(rows);
}
