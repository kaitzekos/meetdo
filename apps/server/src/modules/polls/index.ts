import { z } from 'zod';
import { MAX_POLL_OPTIONS, pollTypes, type PollAnswer, type PollsAudienceSnapshot } from '@meetdo/shared';
import type { FastifyRequest } from 'fastify';
import type { AppContext } from '../../context';
import { HttpError, requireStaff } from '../../http/auth';
import { clientIp } from '../../http/clientIp';
import { AudienceThrottle } from '../../nominations/audienceThrottle';
import { registerPollsRouter } from '../../polls/router';
import {
  PollError,
  answersFor,
  createPoll,
  deletePoll,
  getPoll,
  listPolls,
  publicPolls,
  reorderPolls,
  resetPoll,
  respond,
  setPollState,
  setResponseHidden,
  updatePoll,
} from '../../polls/service';
import type { MeetdoModule } from '../types';

const pollFields = z.object({
  type: z.enum(pollTypes),
  title: z.string().max(300),
  options: z.array(z.string().max(120)).max(MAX_POLL_OPTIONS + 10).optional(),
  multiSelect: z.boolean().optional(),
  scale: z.union([z.literal(5), z.literal(10)]).optional(),
  hideResults: z.boolean().optional(),
});

const answerBody = z.object({
  pollId: z.string().min(1).max(64),
  choices: z.array(z.number().int()).max(MAX_POLL_OPTIONS).optional(),
  text: z.string().max(1000).optional(),
  rating: z.number().int().optional(),
});

/** A tap every half second is plenty for changing your mind; the per-address cap stops floods. */
const throttle = new AudienceThrottle(500);

function staffForPoll(ctx: AppContext, req: FastifyRequest, pollId: string) {
  const poll = getPoll(ctx, pollId);
  if (!poll) throw new HttpError(404, 'Poll not found');
  requireStaff(ctx, req, poll.eventId);
  return poll;
}

export const pollsModule: MeetdoModule = {
  name: 'polls',
  start() {
    registerPollsRouter();
  },
  socket(socket, session, ctx) {
    const ip = clientIp(socket.request, ctx.trustProxy ?? ctx.config.trustProxy);
    socket.on('polls:respond', (raw: unknown, ack?: (r: { ok: boolean; answer?: PollAnswer; error?: string }) => void) => {
      const reply = typeof ack === 'function' ? ack : () => {};
      const parsed = answerBody.safeParse(raw);
      if (!parsed.success) return reply({ ok: false, error: 'That answer could not be read. Try again.' });
      const poll = getPoll(ctx, parsed.data.pollId);
      if (!poll || poll.eventId !== session.eventId) return reply({ ok: false, error: 'This poll is gone. Refresh the page.' });
      if (!throttle.allow(session.eventId, session.deviceId, ip, ctx.now())) return reply({ ok: false, error: 'One moment, then try again.' });
      try {
        reply({ ok: true, answer: respond(ctx, poll.id, session.deviceId, parsed.data) });
      } catch (err) {
        if (err instanceof PollError) return reply({ ok: false, error: err.message });
        console.error('[polls] respond failed', err);
        reply({ ok: false, error: 'Something went wrong. Try again.' });
      }
    });
  },
  snapshot(ctx, session) {
    if (session.role) return { polls: listPolls(ctx, session.eventId) };
    return { polls: publicPolls(ctx, session.eventId), mine: answersFor(ctx, session.eventId, session.deviceId) } satisfies PollsAudienceSnapshot;
  },
  routes(app, ctx) {
    app.get<{ Params: { id: string } }>('/api/events/:id/polls', async (req) => {
      requireStaff(ctx, req, req.params.id);
      return listPolls(ctx, req.params.id);
    });
    app.post<{ Params: { id: string } }>('/api/events/:id/polls', async (req) => {
      requireStaff(ctx, req, req.params.id);
      return createPoll(ctx, req.params.id, pollFields.parse(req.body));
    });
    app.post<{ Params: { id: string } }>('/api/events/:id/polls/order', async (req) => {
      requireStaff(ctx, req, req.params.id);
      reorderPolls(ctx, req.params.id, z.object({ ids: z.array(z.string().max(64)).max(500) }).parse(req.body).ids);
      return { ok: true };
    });
    app.patch<{ Params: { pid: string } }>('/api/polls/:pid', async (req) => {
      staffForPoll(ctx, req, req.params.pid);
      return updatePoll(ctx, req.params.pid, pollFields.partial().parse(req.body));
    });
    app.post<{ Params: { pid: string } }>('/api/polls/:pid/state', async (req) => {
      staffForPoll(ctx, req, req.params.pid);
      return setPollState(ctx, req.params.pid, z.object({ state: z.enum(['open', 'closed']) }).parse(req.body).state);
    });
    app.post<{ Params: { pid: string } }>('/api/polls/:pid/reset', async (req) => {
      staffForPoll(ctx, req, req.params.pid);
      resetPoll(ctx, req.params.pid);
      return { ok: true };
    });
    app.post<{ Params: { pid: string; rid: string } }>('/api/polls/:pid/responses/:rid/hidden', async (req) => {
      staffForPoll(ctx, req, req.params.pid);
      setResponseHidden(ctx, req.params.pid, req.params.rid, z.object({ hidden: z.boolean() }).parse(req.body).hidden);
      return { ok: true };
    });
    app.delete<{ Params: { pid: string } }>('/api/polls/:pid', async (req) => {
      staffForPoll(ctx, req, req.params.pid);
      deletePoll(ctx, req.params.pid);
      return { ok: true };
    });
  },
};
