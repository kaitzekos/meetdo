import { and, asc, eq, inArray, ne } from 'drizzle-orm';
import type {
  LeaderboardRow,
  NominationsSnapshot,
  ReviewItem,
  RoundState,
  RoundSummary,
} from '@meetdo/shared';
import type { AppContext, Role } from '../context';
import { nominationRounds, nomineeAliases, nominees, rawMessages, submissions } from '../db/schema';
import { tallyBallots } from '../domain/ballots';
import {
  AUTO_APPLY_CONFIDENCE,
  extractCandidate,
  matchCandidate,
  normalizeName,
  parseAliasList,
  type KnownNominee,
} from '../domain/names';
import { setActiveItem } from '../events/service';
import { newId } from '../lib/crypto';
import { noteActivity } from '../realtime/activity';
import type { RawMessage } from '../ingest/service';

type RoundRow = typeof nominationRounds.$inferSelect;

export class NominationError extends Error {
  constructor(
    message: string,
    readonly status = 400,
  ) {
    super(message);
  }
}

/** Optional AI step. When set, uncertain or new names are queued instead of decided by rules. */
export interface AiQueue {
  enqueue(item: {
    submissionId: string;
    roundId: string;
    eventId: string;
    text: string;
    candidate: string | null;
  }): void;
}
let aiQueue: AiQueue | null = null;
export const setAiQueue = (q: AiQueue | null) => {
  aiQueue = q;
};

/** Messages with real words and no links are worth an AI look when the rules find no name. */
const worthAskingAi = (text: string) =>
  text.length <= 300 && !/https?:\/\/|www\./i.test(text) && /\p{L}{2,}/u.test(text);

// ---------- reads ----------

export const getRound = (ctx: AppContext, roundId: string) =>
  ctx.db.select().from(nominationRounds).where(eq(nominationRounds.id, roundId)).get();

const toSummary = (r: RoundRow): RoundSummary => ({
  id: r.id,
  category: r.category,
  state: r.state,
  openedAt: r.openedAt,
  closedAt: r.closedAt,
});

export function listRounds(ctx: AppContext, eventId: string): RoundSummary[] {
  return ctx.db
    .select()
    .from(nominationRounds)
    .where(eq(nominationRounds.eventId, eventId))
    .orderBy(asc(nominationRounds.position), asc(nominationRounds.createdAt))
    .all()
    .map(toSummary);
}

export function knownNominees(ctx: AppContext, roundId: string): KnownNominee[] {
  const ns = ctx.db.select().from(nominees).where(eq(nominees.roundId, roundId)).all();
  if (!ns.length) return [];
  const aliases = ctx.db
    .select()
    .from(nomineeAliases)
    .where(
      inArray(
        nomineeAliases.nomineeId,
        ns.map((n) => n.id),
      ),
    )
    .all();
  return ns.map((n) => ({
    id: n.id,
    name: n.name,
    aliases: aliases.filter((a) => a.nomineeId === n.id).map((a) => a.alias),
  }));
}

function roundSubmissions(ctx: AppContext, roundId: string) {
  return ctx.db
    .select({
      id: submissions.id,
      status: submissions.status,
      nomineeId: submissions.nomineeId,
      candidate: submissions.candidate,
      suggestedName: submissions.suggestedName,
      confidence: submissions.confidence,
      reason: submissions.reason,
      decidedBy: submissions.decidedBy,
      senderKey: rawMessages.senderKey,
      senderName: rawMessages.senderName,
      senderEmail: rawMessages.senderEmail,
      identityStrength: rawMessages.identityStrength,
      connector: rawMessages.connector,
      text: rawMessages.text,
      sentAt: rawMessages.sentAt,
    })
    .from(submissions)
    .innerJoin(rawMessages, eq(rawMessages.id, submissions.rawMessageId))
    .where(eq(submissions.roundId, roundId))
    .orderBy(asc(rawMessages.sentAt), asc(rawMessages.receivedAt), asc(rawMessages.id))
    .all();
}

export function leaderboard(ctx: AppContext, roundId: string): LeaderboardRow[] {
  const tally = tallyBallots(roundSubmissions(ctx, roundId));
  const names = new Map(knownNominees(ctx, roundId).map((n) => [n.id, n.name]));
  return [...tally.counts.entries()]
    .map(([nomineeId, count]) => ({ nomineeId, name: names.get(nomineeId) ?? '?', count }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
}

export function snapshot(ctx: AppContext, roundId: string): NominationsSnapshot {
  const round = getRound(ctx, roundId);
  if (!round) throw new NominationError('Round not found', 404);
  const subs = roundSubmissions(ctx, roundId);
  const tally = tallyBallots(subs);
  const known = knownNominees(ctx, roundId);
  const names = new Map(known.map((n) => [n.id, n.name]));
  const board = [...tally.counts.entries()]
    .map(([nomineeId, count]) => ({ nomineeId, name: names.get(nomineeId) ?? '?', count }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
  // Nominees with zero votes still show (preloaded lists, merges in progress).
  for (const n of known)
    if (!tally.counts.has(n.id)) board.push({ nomineeId: n.id, name: n.name, count: 0 });

  const review: ReviewItem[] = subs
    .filter((s) => s.status === 'ambiguous')
    .map((s) => ({
      submissionId: s.id,
      senderName: s.senderName,
      text: s.text,
      sentAt: s.sentAt,
      suggestedNomineeId: s.nomineeId,
      suggestedName: s.nomineeId ? (names.get(s.nomineeId) ?? null) : s.suggestedName,
      confidence: s.confidence,
      reason: s.reason,
    }));
  const counted = new Set(subs.filter((s) => s.status === 'valid').map((s) => s.senderKey));
  return {
    round: toSummary(round),
    leaderboard: board,
    stats: {
      rawSubmissions: subs.length,
      uniqueParticipants: tally.uniqueParticipants,
      validNominations: tally.validNominations,
      pendingReview: review.length + subs.filter((s) => s.status === 'pending').length,
      weakIdentity: subs.some((s) => counted.has(s.senderKey) && s.identityStrength === 'name'),
    },
    review,
  };
}

export function auditLog(ctx: AppContext, roundId: string) {
  const names = new Map(knownNominees(ctx, roundId).map((n) => [n.id, n.name]));
  return roundSubmissions(ctx, roundId).map((s) => ({
    ...s,
    nomineeName: s.nomineeId ? (names.get(s.nomineeId) ?? '') : '',
  }));
}

// ---------- live updates (debounced so bursts become one push) ----------

const pending = new Map<string, ReturnType<typeof setTimeout>>();

export function publish(
  ctx: AppContext,
  eventId: string,
  roundId: string,
  immediate = false,
): void {
  const send = () => {
    pending.delete(roundId);
    // The round (or its event) may have been deleted while this push waited.
    if (!getRound(ctx, roundId)) return;
    const snap = snapshot(ctx, roundId);
    ctx.bus.toStaff(eventId, 'nominations:snapshot', snap);
    ctx.bus.toEvent(eventId, 'nominations:board', {
      round: snap.round,
      leaderboard: snap.leaderboard.filter((r) => r.count > 0),
      totalNominations: snap.stats.validNominations,
    });
  };
  if (immediate) {
    clearTimeout(pending.get(roundId));
    send();
    return;
  }
  if (!pending.has(roundId)) pending.set(roundId, setTimeout(send, 150));
}

// ---------- rounds ----------

function assertEditable(round: RoundRow | undefined): RoundRow {
  if (!round) throw new NominationError('Round not found', 404);
  if (round.state === 'locked')
    throw new NominationError('This round is locked; results are final.', 409);
  return round;
}

function addNomineeRow(
  ctx: AppContext,
  roundId: string,
  name: string,
  aliases: string[],
  source: 'preload' | 'ai' | 'operator',
) {
  const id = newId();
  ctx.db.insert(nominees).values({ id, roundId, name, createdAt: ctx.now() }).run();
  for (const alias of aliases)
    ctx.db.insert(nomineeAliases).values({ id: newId(), nomineeId: id, alias, source }).run();
  return id;
}

export function createRound(
  ctx: AppContext,
  eventId: string,
  category: string,
  aliasList = '',
): RoundSummary {
  const position = listRounds(ctx, eventId).length;
  const row: RoundRow = {
    id: newId(),
    eventId,
    category: category.trim() || `Round ${position + 1}`,
    state: 'draft',
    openedAt: null,
    windowStart: null,
    closedAt: null,
    position,
    createdAt: ctx.now(),
  };
  ctx.db.insert(nominationRounds).values(row).run();
  importNominees(ctx, row.id, aliasList);
  ctx.bus.toStaff(eventId, 'nominations:rounds', listRounds(ctx, eventId));
  return toSummary(row);
}

/** Adds nominees and aliases from "Name = alias, alias" lines, merging into existing names. */
export function importNominees(ctx: AppContext, roundId: string, aliasList: string): number {
  const round = assertEditable(getRound(ctx, roundId));
  const entries = parseAliasList(aliasList);
  for (const entry of entries) {
    const known = knownNominees(ctx, roundId);
    const existing = known.find((k) => normalizeName(k.name) === normalizeName(entry.name));
    if (existing) {
      for (const alias of entry.aliases)
        addAlias(ctx, roundId, existing.id, alias, 'preload', false);
    } else addNomineeRow(ctx, roundId, entry.name, entry.aliases, 'preload');
  }
  if (entries.length) publish(ctx, round.eventId, roundId, true);
  return entries.length;
}

export function setRoundState(ctx: AppContext, roundId: string, state: RoundState): RoundSummary {
  const round = getRound(ctx, roundId);
  if (!round) throw new NominationError('Round not found', 404);
  if (round.state === 'locked')
    throw new NominationError('This round is locked; results are final.', 409);
  const patch: Partial<RoundRow> = { state };
  if (state === 'open') {
    if (!round.openedAt) patch.openedAt = ctx.now();
    if (round.state !== 'open') patch.windowStart = ctx.now();
    patch.closedAt = null;
    // One open round per event: chat cannot say which category it means.
    ctx.db
      .update(nominationRounds)
      .set({ state: 'paused' })
      .where(
        and(
          eq(nominationRounds.eventId, round.eventId),
          eq(nominationRounds.state, 'open'),
          ne(nominationRounds.id, roundId),
        ),
      )
      .run();
  }
  if (state === 'closed' || state === 'locked') patch.closedAt = round.closedAt ?? ctx.now();
  ctx.db.update(nominationRounds).set(patch).where(eq(nominationRounds.id, roundId)).run();
  ctx.bus.toStaff(round.eventId, 'nominations:rounds', listRounds(ctx, round.eventId));
  publish(ctx, round.eventId, roundId, true);
  // Opening or resuming is when the room needs to see the count, as with a poll or a quiz lobby.
  if (state === 'open') setActiveItem(ctx, round.eventId, { module: 'nominations', id: roundId });
  return toSummary({ ...round, ...patch });
}

export function openRoundFor(ctx: AppContext, eventId: string): RoundRow | undefined {
  return ctx.db
    .select()
    .from(nominationRounds)
    .where(and(eq(nominationRounds.eventId, eventId), eq(nominationRounds.state, 'open')))
    .get();
}

/** Copies a round's category, nominees and aliases into a fresh draft (reuse for the next event or round). */
export function duplicateRound(
  ctx: AppContext,
  roundId: string,
  targetEventId?: string,
): RoundSummary {
  const round = getRound(ctx, roundId);
  if (!round) throw new NominationError('Round not found', 404);
  const lines = knownNominees(ctx, roundId)
    .map((n) => (n.aliases.length ? `${n.name} = ${n.aliases.join(', ')}` : n.name))
    .join('\n');
  return createRound(ctx, targetEventId ?? round.eventId, `${round.category}`, lines);
}

// ---------- intake ----------

/** Turns one chat message into a submission for the open round, if any. */
export function submitFromMessage(ctx: AppContext, eventId: string, msg: RawMessage): boolean {
  const round = openRoundFor(ctx, eventId);
  const windowStart = round?.windowStart ?? round?.openedAt;
  if (!round || (windowStart && msg.sentAt < windowStart - 5_000)) return false;

  const candidate = extractCandidate(msg.text);
  const id = newId();
  const base = { id, rawMessageId: msg.id, roundId: round.id, candidate, createdAt: ctx.now() };

  if (!candidate && aiQueue && worthAskingAi(msg.text)) {
    // The rules saw no plain name ("Priya for sure", "the host of that podcast"); let the AI read it.
    ctx.db
      .insert(submissions)
      .values({ ...base, status: 'pending', confidence: 0, reason: 'waiting for AI' })
      .run();
    aiQueue.enqueue({
      submissionId: id,
      roundId: round.id,
      eventId,
      text: msg.text,
      candidate: null,
    });
    publish(ctx, eventId, round.id);
    noteActivity(ctx, eventId, 'nominations');
    return true;
  }
  if (!candidate) {
    ctx.db
      .insert(submissions)
      .values({ ...base, status: 'ignored', reason: 'not a nomination', decidedBy: 'rule' })
      .run();
    publish(ctx, eventId, round.id);
    return true;
  }

  const m = matchCandidate(candidate, knownNominees(ctx, round.id));
  if (m.kind === 'match' && m.confidence >= AUTO_APPLY_CONFIDENCE) {
    ctx.db
      .insert(submissions)
      .values({
        ...base,
        status: 'valid',
        nomineeId: m.nomineeId,
        confidence: m.confidence,
        reason: m.reason,
        decidedBy: 'rule',
      })
      .run();
  } else if (aiQueue) {
    ctx.db
      .insert(submissions)
      .values({ ...base, status: 'pending', confidence: m.confidence, reason: 'waiting for AI' })
      .run();
    aiQueue.enqueue({ submissionId: id, roundId: round.id, eventId, text: msg.text, candidate });
  } else if (m.kind === 'new' && m.confidence >= AUTO_APPLY_CONFIDENCE) {
    const nomineeId = addNomineeRow(ctx, round.id, m.name, [], 'operator');
    ctx.db
      .insert(submissions)
      .values({
        ...base,
        status: 'valid',
        nomineeId,
        confidence: m.confidence,
        reason: m.reason,
        decidedBy: 'rule',
      })
      .run();
  } else {
    ctx.db
      .insert(submissions)
      .values({
        ...base,
        status: 'ambiguous',
        nomineeId: m.kind === 'ambiguous' ? (m.candidateIds[0] ?? null) : null,
        suggestedName: m.kind === 'new' ? m.name : null,
        confidence: m.confidence,
        reason: m.reason,
        decidedBy: 'rule',
      })
      .run();
  }
  publish(ctx, eventId, round.id);
  noteActivity(ctx, eventId, 'nominations');
  return true;
}

export interface AiDecision {
  submissionId: string;
  isNomination: boolean;
  /** Existing nominee id the message refers to. */
  nomineeId: string | null;
  /** Proposed canonical name when it is a new person. */
  name: string | null;
  confidence: number;
  reason: string;
}

/** source nominee id -> merge target, for AI answers already in flight when the merge happened. */
const mergedInto = new Map<string, string>();
function followMerges(id: string): string {
  for (let hops = 0; mergedInto.has(id) && hops < 50; hops++) id = mergedInto.get(id)!;
  return id;
}

/** Applies AI decisions to pending submissions. */
export function applyAiDecisions(ctx: AppContext, roundId: string, decisions: AiDecision[]): void {
  const round = getRound(ctx, roundId);
  if (!round) return;
  // Locked results are final: answers that arrive after the lock change nothing.
  if (round.state === 'locked')
    return releasePendingToRules(
      ctx,
      roundId,
      decisions.map((d) => d.submissionId),
      'round was locked before the AI answered',
    );
  for (const d of decisions) {
    const sub = ctx.db.select().from(submissions).where(eq(submissions.id, d.submissionId)).get();
    if (!sub || sub.status !== 'pending') continue;
    const known = knownNominees(ctx, roundId);
    let status: 'valid' | 'ambiguous' | 'ignored' = 'ambiguous';
    let nomineeId: string | null = null;
    let suggestedName: string | null = null;
    // The AI saw the list before the call; a nominee merged away since then lives on in its target.
    const aiNomineeId = d.nomineeId ? followMerges(d.nomineeId) : null;

    if (!d.isNomination) status = d.confidence >= AUTO_APPLY_CONFIDENCE ? 'ignored' : 'ambiguous';
    else if (aiNomineeId && known.some((k) => k.id === aiNomineeId)) {
      nomineeId = aiNomineeId;
      status = d.confidence >= AUTO_APPLY_CONFIDENCE ? 'valid' : 'ambiguous';
    } else if (d.name) {
      // Re-check against nominees created earlier in this batch so one person is not created twice.
      const again = matchCandidate(d.name, known);
      if (again.kind === 'match' && again.confidence >= 0.94) {
        nomineeId = again.nomineeId;
        status = d.confidence >= AUTO_APPLY_CONFIDENCE ? 'valid' : 'ambiguous';
      } else if (d.confidence >= AUTO_APPLY_CONFIDENCE) {
        nomineeId = addNomineeRow(ctx, roundId, d.name, [], 'ai');
        status = 'valid';
      } else suggestedName = d.name;
    }
    ctx.db
      .update(submissions)
      .set({
        status,
        nomineeId,
        suggestedName,
        confidence: d.confidence,
        reason: d.reason,
        decidedBy: 'ai',
      })
      .where(eq(submissions.id, d.submissionId))
      .run();
  }
  publish(ctx, round.eventId, roundId);
}

/** Falls back to rule decisions when the AI step fails, so nothing waits forever. */
export function releasePendingToRules(
  ctx: AppContext,
  roundId: string,
  submissionIds: string[],
  reason: string,
): void {
  const round = getRound(ctx, roundId);
  if (!round || !submissionIds.length) return;
  ctx.db
    .update(submissions)
    .set({ status: 'ambiguous', reason, decidedBy: 'rule' })
    .where(and(inArray(submissions.id, submissionIds), eq(submissions.status, 'pending')))
    .run();
  publish(ctx, round.eventId, roundId);
}

// ---------- operator corrections ----------

function roundOfSubmission(ctx: AppContext, submissionId: string) {
  const sub = ctx.db.select().from(submissions).where(eq(submissions.id, submissionId)).get();
  if (!sub) throw new NominationError('Submission not found', 404);
  return { sub, round: assertEditable(getRound(ctx, sub.roundId)) };
}

export function addAlias(
  ctx: AppContext,
  roundId: string,
  nomineeId: string,
  alias: string,
  source: 'preload' | 'merge' | 'ai' | 'operator',
  notify = true,
): void {
  const n = knownNominees(ctx, roundId).find((k) => k.id === nomineeId);
  if (!n) throw new NominationError('Nominee not found', 404);
  const norm = normalizeName(alias);
  if (!norm || [n.name, ...n.aliases].some((a) => normalizeName(a) === norm)) return;
  ctx.db
    .insert(nomineeAliases)
    .values({ id: newId(), nomineeId, alias: alias.trim(), source })
    .run();
  if (notify) publish(ctx, getRound(ctx, roundId)!.eventId, roundId, true);
}

/** Operator decision on a review item: assign to a nominee, create a new one, or ignore. */
export function resolveSubmission(
  ctx: AppContext,
  submissionId: string,
  decision: { nomineeId: string } | { newName: string } | { ignore: true },
): void {
  const { sub, round } = roundOfSubmission(ctx, submissionId);
  if ('ignore' in decision) {
    ctx.db
      .update(submissions)
      .set({ status: 'ignored', decidedBy: 'operator', reason: 'ignored by operator' })
      .where(eq(submissions.id, submissionId))
      .run();
  } else {
    const nomineeId =
      'nomineeId' in decision ? decision.nomineeId : addNominee(ctx, round.id, decision.newName);
    if (!knownNominees(ctx, round.id).some((k) => k.id === nomineeId))
      throw new NominationError('Nominee not found', 404);
    ctx.db
      .update(submissions)
      .set({
        status: 'valid',
        nomineeId,
        confidence: 1,
        decidedBy: 'operator',
        reason: 'confirmed by operator',
      })
      .where(eq(submissions.id, submissionId))
      .run();
    // Learn: the same wording counts automatically next time.
    if (sub.candidate) addAlias(ctx, round.id, nomineeId, sub.candidate, 'operator', false);
  }
  publish(ctx, round.eventId, round.id, true);
}

export function removeSubmission(ctx: AppContext, submissionId: string): void {
  const { round } = roundOfSubmission(ctx, submissionId);
  ctx.db
    .update(submissions)
    .set({ status: 'removed', decidedBy: 'operator', reason: 'removed by operator' })
    .where(eq(submissions.id, submissionId))
    .run();
  publish(ctx, round.eventId, round.id, true);
}

export function renameNominee(
  ctx: AppContext,
  roundId: string,
  nomineeId: string,
  name: string,
): void {
  const round = assertEditable(getRound(ctx, roundId));
  const old = knownNominees(ctx, roundId).find((k) => k.id === nomineeId);
  if (!old) throw new NominationError('Nominee not found', 404);
  ctx.db.update(nominees).set({ name: name.trim() }).where(eq(nominees.id, nomineeId)).run();
  addAlias(ctx, roundId, nomineeId, old.name, 'operator', false);
  publish(ctx, round.eventId, roundId, true);
}

/** Moves every nomination and alias from source into target, then remembers source's name as an alias. */
export function mergeNominees(
  ctx: AppContext,
  roundId: string,
  sourceId: string,
  targetId: string,
): void {
  const round = assertEditable(getRound(ctx, roundId));
  if (sourceId === targetId) return;
  const known = knownNominees(ctx, roundId);
  const source = known.find((k) => k.id === sourceId);
  if (!source || !known.some((k) => k.id === targetId))
    throw new NominationError('Nominee not found', 404);
  ctx.db.transaction((tx) => {
    tx.update(submissions)
      .set({ nomineeId: targetId })
      .where(eq(submissions.nomineeId, sourceId))
      .run();
    tx.update(nomineeAliases)
      .set({ nomineeId: targetId })
      .where(eq(nomineeAliases.nomineeId, sourceId))
      .run();
    tx.insert(nomineeAliases)
      .values({ id: newId(), nomineeId: targetId, alias: source.name, source: 'merge' })
      .run();
    tx.delete(nominees).where(eq(nominees.id, sourceId)).run();
  });
  mergedInto.set(sourceId, targetId);
  publish(ctx, round.eventId, roundId, true);
}

export function addNominee(ctx: AppContext, roundId: string, name: string): string {
  const round = assertEditable(getRound(ctx, roundId));
  const existing = knownNominees(ctx, roundId).find(
    (k) => normalizeName(k.name) === normalizeName(name),
  );
  if (existing) return existing.id;
  const id = addNomineeRow(ctx, roundId, name.trim(), [], 'operator');
  publish(ctx, round.eventId, roundId, true);
  return id;
}

/** Locked results are final: only the admin may delete a locked round. */
export function deleteRound(ctx: AppContext, roundId: string, role: Role): void {
  const round = getRound(ctx, roundId);
  if (!round) return;
  if (round.state === 'locked' && role !== 'admin')
    throw new NominationError('This round is locked. Only the event admin can delete it.', 403);
  ctx.db.delete(nominationRounds).where(eq(nominationRounds.id, roundId)).run();
  clearTimeout(pending.get(roundId));
  pending.delete(roundId);
  ctx.bus.toStaff(round.eventId, 'nominations:rounds', listRounds(ctx, round.eventId));
}

// ---------- export ----------

const csvCell = (v: unknown) => {
  const s = v == null ? '' : String(v);
  // Neutralise spreadsheet formulas and quote everything.
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return `"${safe.replace(/"/g, '""')}"`;
};
const csv = (rows: unknown[][]) => rows.map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n';

export function resultsCsv(ctx: AppContext, roundId: string): string {
  const snap = snapshot(ctx, roundId);
  return csv([
    ['rank', 'nominee', 'nominations', 'category', 'round_state'],
    ...snap.leaderboard.map((r, i) => [
      i + 1,
      r.name,
      r.count,
      snap.round.category,
      snap.round.state,
    ]),
  ]);
}

export function auditCsv(ctx: AppContext, roundId: string): string {
  return csv([
    [
      'sent_at_iso',
      'connector',
      'sender_name',
      'sender_email',
      'sender_key',
      'message',
      'status',
      'nominee',
      'confidence',
      'decided_by',
      'reason',
    ],
    ...auditLog(ctx, roundId).map((s) => [
      new Date(s.sentAt).toISOString(),
      s.connector,
      s.senderName,
      s.senderEmail ?? '',
      s.senderKey,
      s.text,
      s.status,
      s.nomineeName,
      s.confidence.toFixed(2),
      s.decidedBy,
      s.reason,
    ]),
  ]);
}
