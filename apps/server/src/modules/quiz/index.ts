import { z } from 'zod';
import { quizActions, quizSaveSchema, type QuizSync } from '@meetdo/shared';
import type { FastifyRequest } from 'fastify';
import { clientIp } from '../../http/clientIp';
import { burstGuard } from '../../realtime/burstGuard';
import { AudienceThrottle } from '../../nominations/audienceThrottle';
import type { AppContext } from '../../context';
import { getEvent, readActiveItem } from '../../events/service';
import { HttpError, requireStaff } from '../../http/auth';
import {
  answer,
  control,
  createQuiz,
  deleteQuiz,
  getQuiz,
  join,
  listQuizzes,
  playerView,
  publicQuizFor,
  publicView,
  quizDetail,
  QuizError,
  resumeTimers,
  saveQuiz,
} from '../../quiz/service';
import type { MeetdoModule, SocketSession } from '../types';

function staffForQuiz(ctx: AppContext, req: FastifyRequest, quizId: string) {
  const quiz = getQuiz(ctx, quizId);
  if (!quiz) throw new HttpError(404, 'Quiz not found');
  requireStaff(ctx, req, quiz.eventId);
  return quiz;
}

function sync(ctx: AppContext, session: SocketSession, quizId?: string): QuizSync {
  const event = getEvent(ctx, session.eventId);
  const quiz = event ? publicQuizFor(ctx, event.id, readActiveItem(event), quizId) : undefined;
  return quiz ? { quiz: publicView(ctx, quiz), me: playerView(ctx, quiz, session.deviceId) } : { quiz: null, me: null };
}

/** One join per device every 2s and a per-IP cap, so one machine cannot fill a lobby with fake players. */
const joinThrottle = new AudienceThrottle();

type Ack = (r: { ok: boolean; error?: string; [k: string]: unknown }) => void;

/** Runs a socket action and answers through the ack, turning quiz errors into plain messages. */
function handle(ack: unknown, fn: () => Record<string, unknown> | void) {
  const reply: Ack = typeof ack === 'function' ? (ack as Ack) : () => {};
  try {
    reply({ ok: true, ...(fn() ?? {}) });
  } catch (err) {
    if (err instanceof QuizError) return reply({ ok: false, error: err.message });
    console.error('[quiz]', err);
    reply({ ok: false, error: 'Something went wrong. Try again.' });
  }
}

const joinBody = z.object({ quizId: z.string().max(64), nickname: z.string().max(200) });
const answerBody = z.object({ quizId: z.string().max(64), index: z.number().int().min(0), option: z.number().int().min(0).max(5) });
const syncBody = z.object({ quizId: z.string().max(64).optional() }).optional();

export const quizModule: MeetdoModule = {
  name: 'quiz',
  start(ctx) {
    resumeTimers(ctx);
  },
  socket(socket, session, ctx) {
    const own = (quizId: string) => getQuiz(ctx, quizId)?.eventId === session.eventId;
    const ip = clientIp(socket.request, ctx.trustProxy ?? ctx.config.trustProxy);
    socket.on('quiz:join', (raw: unknown, ack?: unknown) =>
      handle(ack, () => {
        const b = joinBody.safeParse(raw);
        if (!b.success) throw new QuizError(b.error.issues[0]?.message ?? 'Pick a nickname.');
        if (!own(b.data.quizId)) throw new QuizError('This quiz is not open to join.');
        if (!joinThrottle.allow(session.eventId, session.deviceId, ip, ctx.now())) throw new QuizError('One moment, then try again.');
        return { me: join(ctx, b.data.quizId, session.deviceId, b.data.nickname) };
      }),
    );
    socket.on('quiz:answer', (raw: unknown, ack?: unknown) =>
      handle(ack, () => {
        const b = answerBody.safeParse(raw);
        if (!b.success || !own(b.data.quizId)) throw new QuizError('Pick one of the options.');
        answer(ctx, b.data.quizId, session.deviceId, b.data.index, b.data.option);
      }),
    );
    const burst = burstGuard();
    let lastSync: { key: string; value: QuizSync } | null = null;
    socket.on('quiz:sync', (raw: unknown, ack?: unknown) => {
      if (typeof ack !== 'function') return;
      const b = syncBody.safeParse(raw);
      const quizId = b.success ? b.data?.quizId : undefined;
      // Normal clients always get fresh state; one hammering sync gets its last answer back.
      if (burst(Date.now()) || !lastSync || lastSync.key !== (quizId ?? ''))
        lastSync = { key: quizId ?? '', value: sync(ctx, session, quizId) };
      ack(lastSync.value);
    });
  },
  snapshot(ctx, session) {
    if (session.role) return { quizzes: listQuizzes(ctx, session.eventId) };
    return sync(ctx, session);
  },
  routes(app, ctx) {
    app.get<{ Params: { id: string } }>('/api/events/:id/quizzes', async (req) => {
      requireStaff(ctx, req, req.params.id);
      return listQuizzes(ctx, req.params.id);
    });
    app.post<{ Params: { id: string } }>('/api/events/:id/quizzes', async (req) => {
      requireStaff(ctx, req, req.params.id);
      return createQuiz(ctx, req.params.id, z.object({ title: z.string().max(120).default('') }).parse(req.body ?? {}).title);
    });
    app.get<{ Params: { qid: string } }>('/api/quizzes/:qid', async (req) => {
      const quiz = staffForQuiz(ctx, req, req.params.qid);
      return { detail: quizDetail(ctx, quiz.id), live: publicView(ctx, quiz) };
    });
    app.put<{ Params: { qid: string } }>('/api/quizzes/:qid', async (req) => {
      staffForQuiz(ctx, req, req.params.qid);
      return saveQuiz(ctx, req.params.qid, quizSaveSchema.parse(req.body));
    });
    app.delete<{ Params: { qid: string } }>('/api/quizzes/:qid', async (req) => {
      staffForQuiz(ctx, req, req.params.qid);
      deleteQuiz(ctx, req.params.qid);
      return { ok: true };
    });
    app.post<{ Params: { qid: string } }>('/api/quizzes/:qid/control', async (req) => {
      staffForQuiz(ctx, req, req.params.qid);
      const quiz = control(ctx, req.params.qid, z.object({ action: z.enum(quizActions) }).parse(req.body).action);
      return publicView(ctx, quiz);
    });
  },
};
