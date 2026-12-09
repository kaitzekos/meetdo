import { z } from 'zod';
import { questionStatuses, type QaSnapshot } from '@meetdo/shared';
import type { FastifyRequest } from 'fastify';
import type { AppContext } from '../../context';
import { getEvent, readSettings } from '../../events/service';
import { requireStaff } from '../../http/auth';
import { clientIp } from '../../http/clientIp';
import { AudienceThrottle } from '../../nominations/audienceThrottle';
import { registerQaRouter } from '../../qa/router';
import {
  QUESTION_MAX,
  QaError,
  createQuestion,
  isPublic,
  listQuestions,
  questionOrThrow,
  setQuestionStatus,
  setReply,
  starQuestion,
  toggleVote,
  votedBy,
} from '../../qa/service';
import type { MeetdoModule } from '../types';

type Ack = (r: Record<string, unknown>) => void;

const throttle = new AudienceThrottle();
/** Upvotes are quick taps across several questions, so the per-device gap is short; the IP cap stops one machine faking a crowd. */
const voteThrottle = new AudienceThrottle(250, 1200);

function staffForQuestion(ctx: AppContext, req: FastifyRequest, questionId: string) {
  const q = questionOrThrow(ctx, questionId);
  requireStaff(ctx, req, q.eventId);
  return q;
}

export const qaModule: MeetdoModule = {
  name: 'qa',
  start() {
    registerQaRouter();
  },
  socket(socket, session, ctx) {
    const ask = z.object({ text: z.string().trim().min(1).max(QUESTION_MAX), name: z.string().trim().max(80).optional() });
    const vote = z.object({ questionId: z.string().min(1).max(64) });
    const ip = clientIp(socket.request, ctx.trustProxy ?? ctx.config.trustProxy);

    socket.on('qa:ask', (raw: unknown, ack?: Ack) => {
      const reply = typeof ack === 'function' ? ack : () => {};
      const parsed = ask.safeParse(raw);
      if (!parsed.success) return reply({ ok: false, error: `Type a question of up to ${QUESTION_MAX} characters.` });
      const event = getEvent(ctx, session.eventId);
      if (!event) return reply({ ok: false, error: 'This event no longer exists.' });
      if (readSettings(event).requireName && !parsed.data.name) return reply({ ok: false, error: 'Add your name above, then send again.' });
      if (!throttle.allow(session.eventId, session.deviceId, ip, ctx.now())) return reply({ ok: false, error: 'One moment, then try again.' });
      const q = createQuestion(ctx, event.id, { text: parsed.data.text, authorName: parsed.data.name, deviceId: session.deviceId, source: 'meetdo' });
      reply({ ok: true, status: q.status });
    });

    socket.on('qa:vote', (raw: unknown, ack?: Ack) => {
      const reply = typeof ack === 'function' ? ack : () => {};
      const parsed = vote.safeParse(raw);
      if (!parsed.success) return reply({ ok: false, error: 'Question not found' });
      if (!voteThrottle.allow(session.eventId, session.deviceId, ip, ctx.now())) return reply({ ok: false, error: 'One moment, then try again.' });
      try {
        reply({ ok: true, ...toggleVote(ctx, session.eventId, parsed.data.questionId, session.deviceId) });
      } catch (err) {
        reply({ ok: false, error: err instanceof QaError ? err.message : 'That did not go through. Try again.' });
      }
    });
  },
  snapshot(ctx, session): QaSnapshot {
    const all = listQuestions(ctx, session.eventId);
    if (session.role) return { questions: all };
    return { questions: all.filter(isPublic), voted: votedBy(ctx, session.eventId, session.deviceId) };
  },
  routes(app, ctx) {
    app.get<{ Params: { id: string } }>('/api/events/:id/questions', async (req) => {
      requireStaff(ctx, req, req.params.id);
      return listQuestions(ctx, req.params.id);
    });
    app.post<{ Params: { qid: string } }>('/api/questions/:qid/status', async (req) => {
      staffForQuestion(ctx, req, req.params.qid);
      setQuestionStatus(ctx, req.params.qid, z.object({ status: z.enum(questionStatuses) }).parse(req.body).status);
      return { ok: true };
    });
    app.post<{ Params: { qid: string } }>('/api/questions/:qid/star', async (req) => {
      staffForQuestion(ctx, req, req.params.qid);
      starQuestion(ctx, req.params.qid, z.object({ starred: z.boolean() }).parse(req.body).starred);
      return { ok: true };
    });
    app.put<{ Params: { qid: string } }>('/api/questions/:qid/reply', async (req) => {
      staffForQuestion(ctx, req, req.params.qid);
      setReply(ctx, req.params.qid, z.object({ text: z.string().max(2000) }).parse(req.body).text);
      return { ok: true };
    });
  },
};
