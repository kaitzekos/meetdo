import { z } from 'zod';
import { roundStates, type SubmissionLogItem } from '@meetdo/shared';
import { getEvent, getEventByCode, readSettings } from '../../events/service';
import { ingestMessages } from '../../ingest/service';
import { newId } from '../../lib/crypto';
import { clientIp } from '../../http/clientIp';
import { AudienceThrottle } from '../../nominations/audienceThrottle';
import { HttpError, requireStaff } from '../../http/auth';
import type { AppContext } from '../../context';
import { registerNominationsRouter } from '../../nominations/router';
import {
  addAlias,
  addNominee,
  auditCsv,
  auditLog,
  createRound,
  deleteRound,
  duplicateRound,
  getRound,
  importNominees,
  leaderboard,
  listRounds,
  mergeNominees,
  openRoundFor,
  removeSubmission,
  renameNominee,
  resolveSubmission,
  resultsCsv,
  setRoundState,
  snapshot,
} from '../../nominations/service';
import { submissions } from '../../db/schema';
import { eq } from 'drizzle-orm';
import type { FastifyRequest } from 'fastify';
import type { MeetdoModule } from '../types';

function staffForRound(ctx: AppContext, req: FastifyRequest, roundId: string) {
  const round = getRound(ctx, roundId);
  if (!round) throw new HttpError(404, 'Round not found');
  requireStaff(ctx, req, round.eventId);
  return round;
}

const throttle = new AudienceThrottle();

/** The round the public board shows: the open one, else the most recently closed. */
function publicRound(ctx: AppContext, eventId: string) {
  const open = openRoundFor(ctx, eventId);
  if (open) return open;
  const rounds = listRounds(ctx, eventId).filter((r) => r.state === 'closed' || r.state === 'locked' || r.state === 'paused');
  return rounds.length ? getRound(ctx, rounds[rounds.length - 1]!.id) : undefined;
}

export const nominationsModule: MeetdoModule = {
  name: 'nominations',
  start() {
    registerNominationsRouter();
  },
  /** Audience members on the meetdo page nominate through the same pipeline as chat (connector "meetdo"). */
  socket(socket, session, ctx) {
    const body = z.object({ text: z.string().trim().min(1).max(200), name: z.string().trim().max(80).optional() });
    const ip = clientIp(socket.request, ctx.trustProxy ?? ctx.config.trustProxy);
    socket.on('nominations:submit', (raw: unknown, ack?: (r: { ok: boolean; error?: string }) => void) => {
      const reply = typeof ack === 'function' ? ack : () => {};
      const parsed = body.safeParse(raw);
      if (!parsed.success) return reply({ ok: false, error: 'Type a name first.' });
      const now = ctx.now();
      if (!throttle.allow(session.eventId, session.deviceId, ip, now))
        return reply({ ok: false, error: 'One moment, then try again.' });
      const event = getEvent(ctx, session.eventId);
      if (!event || !readSettings(event).audienceNominations) return reply({ ok: false, error: 'Nominations from this page are off.' });
      if (!openRoundFor(ctx, event.id)) return reply({ ok: false, error: 'Nominations are closed right now.' });
      ingestMessages(ctx, event.id, [
        {
          connector: 'meetdo',
          platformMessageId: newId(),
          senderId: session.deviceId,
          senderName: parsed.data.name || 'Audience member',
          text: parsed.data.text,
          sentAt: now,
        },
      ]);
      reply({ ok: true });
    });
  },
  snapshot(ctx, session) {
    if (session.role) return { rounds: listRounds(ctx, session.eventId) };
    const round = publicRound(ctx, session.eventId);
    return round ? { board: { round: { id: round.id, category: round.category, state: round.state }, leaderboard: leaderboard(ctx, round.id) } } : {};
  },
  routes(app, ctx) {
    app.get<{ Params: { id: string } }>('/api/events/:id/rounds', async (req) => {
      requireStaff(ctx, req, req.params.id);
      return listRounds(ctx, req.params.id);
    });
    app.post<{ Params: { id: string } }>('/api/events/:id/rounds', async (req) => {
      requireStaff(ctx, req, req.params.id);
      const body = z.object({ category: z.string().max(120).default(''), nominees: z.string().max(50_000).default('') }).parse(req.body);
      return createRound(ctx, req.params.id, body.category, body.nominees);
    });
    app.get<{ Params: { rid: string } }>('/api/rounds/:rid', async (req) => {
      staffForRound(ctx, req, req.params.rid);
      return snapshot(ctx, req.params.rid);
    });
    app.post<{ Params: { rid: string } }>('/api/rounds/:rid/state', async (req) => {
      staffForRound(ctx, req, req.params.rid);
      return setRoundState(ctx, req.params.rid, z.object({ state: z.enum(roundStates) }).parse(req.body).state);
    });
    app.post<{ Params: { rid: string } }>('/api/rounds/:rid/nominees', async (req) => {
      staffForRound(ctx, req, req.params.rid);
      return { id: addNominee(ctx, req.params.rid, z.object({ name: z.string().trim().min(1).max(200) }).parse(req.body).name) };
    });
    app.post<{ Params: { rid: string } }>('/api/rounds/:rid/nominees/import', async (req) => {
      staffForRound(ctx, req, req.params.rid);
      return { imported: importNominees(ctx, req.params.rid, z.object({ text: z.string().max(50_000) }).parse(req.body).text) };
    });
    app.patch<{ Params: { rid: string; nid: string } }>('/api/rounds/:rid/nominees/:nid', async (req) => {
      staffForRound(ctx, req, req.params.rid);
      renameNominee(ctx, req.params.rid, req.params.nid, z.object({ name: z.string().trim().min(1).max(200) }).parse(req.body).name);
      return { ok: true };
    });
    app.post<{ Params: { rid: string } }>('/api/rounds/:rid/merge', async (req) => {
      staffForRound(ctx, req, req.params.rid);
      const b = z.object({ sourceId: z.string(), targetId: z.string() }).parse(req.body);
      mergeNominees(ctx, req.params.rid, b.sourceId, b.targetId);
      return { ok: true };
    });
    app.post<{ Params: { rid: string } }>('/api/rounds/:rid/aliases', async (req) => {
      staffForRound(ctx, req, req.params.rid);
      const b = z.object({ nomineeId: z.string(), alias: z.string().trim().min(1).max(200) }).parse(req.body);
      addAlias(ctx, req.params.rid, b.nomineeId, b.alias, 'operator');
      return { ok: true };
    });
    app.post<{ Params: { rid: string } }>('/api/rounds/:rid/duplicate', async (req) => {
      staffForRound(ctx, req, req.params.rid);
      return duplicateRound(ctx, req.params.rid);
    });
    app.delete<{ Params: { rid: string } }>('/api/rounds/:rid', async (req) => {
      const round = staffForRound(ctx, req, req.params.rid);
      const { role } = requireStaff(ctx, req, round.eventId);
      deleteRound(ctx, req.params.rid, role);
      return { ok: true };
    });
    app.post<{ Params: { sid: string } }>('/api/submissions/:sid/resolve', async (req) => {
      const sub = ctx.db.select().from(submissions).where(eq(submissions.id, req.params.sid)).get();
      if (!sub) throw new HttpError(404, 'Submission not found');
      staffForRound(ctx, req, sub.roundId);
      const b = z
        .union([
          z.object({ nomineeId: z.string() }),
          z.object({ newName: z.string().trim().min(1).max(200) }),
          z.object({ ignore: z.literal(true) }),
        ])
        .parse(req.body);
      resolveSubmission(ctx, req.params.sid, b);
      return { ok: true };
    });
    app.post<{ Params: { sid: string } }>('/api/submissions/:sid/remove', async (req) => {
      const sub = ctx.db.select().from(submissions).where(eq(submissions.id, req.params.sid)).get();
      if (!sub) throw new HttpError(404, 'Submission not found');
      staffForRound(ctx, req, sub.roundId);
      removeSubmission(ctx, req.params.sid);
      return { ok: true };
    });
    /** Recent submissions, newest first, marking the one ballot per participant that counts. */
    app.get<{ Params: { rid: string } }>('/api/rounds/:rid/submissions', async (req): Promise<SubmissionLogItem[]> => {
      staffForRound(ctx, req, req.params.rid);
      const log = auditLog(ctx, req.params.rid);
      const counting = new Map<string, string>();
      for (const s of log) if (s.status === 'valid') counting.set(s.senderKey, s.id);
      return log
        .slice(-500)
        .reverse()
        .map((s) => ({
          id: s.id,
          status: s.status as SubmissionLogItem['status'],
          nomineeId: s.nomineeId,
          nomineeName: s.nomineeName,
          candidate: s.candidate,
          senderName: s.senderName,
          identityStrength: s.identityStrength as SubmissionLogItem['identityStrength'],
          connector: s.connector,
          text: s.text,
          sentAt: s.sentAt,
          counted: counting.get(s.senderKey) === s.id,
        }));
    });
    app.get<{ Params: { rid: string } }>('/api/rounds/:rid/results.csv', async (req, reply) => {
      const round = staffForRound(ctx, req, req.params.rid);
      reply.header('content-type', 'text/csv; charset=utf-8');
      reply.header('content-disposition', `attachment; filename="${round.category.replace(/[^\w-]+/g, '_')}-results.csv"`);
      return resultsCsv(ctx, req.params.rid);
    });
    app.get<{ Params: { rid: string } }>('/api/rounds/:rid/audit.csv', async (req, reply) => {
      const round = staffForRound(ctx, req, req.params.rid);
      reply.header('content-type', 'text/csv; charset=utf-8');
      reply.header('content-disposition', `attachment; filename="${round.category.replace(/[^\w-]+/g, '_')}-audit.csv"`);
      return auditCsv(ctx, req.params.rid);
    });
    /** Public board for the overlay and presenter: names and counts only. */
    app.get<{ Params: { code: string }; Querystring: { round?: string } }>('/api/public/:code/board', { config: { rateLimit: { max: 60, timeWindow: '1 minute' } } }, async (req) => {
      const event = getEventByCode(ctx, req.params.code);
      if (!event) throw new HttpError(404, 'Event not found');
      const round = req.query.round ? getRound(ctx, req.query.round) : publicRound(ctx, event.id);
      if (!round || round.eventId !== event.id) return { round: null, leaderboard: [] };
      return {
        round: { id: round.id, category: round.category, state: round.state },
        leaderboard: leaderboard(ctx, round.id),
      };
    });
  },
};
