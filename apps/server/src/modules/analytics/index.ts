import { z } from 'zod';
import type { EventSummary } from '@meetdo/shared';
import { HttpError, requireStaff } from '../../http/auth';
import type { MeetdoModule } from '../types';
import { eventAnalytics, reportCsv } from './analytics';
import { duplicateEvent } from './duplicate';

/** Event analytics, the event report CSV, light summaries for "Your events", and duplicating an event's setup. */
export const analyticsModule: MeetdoModule = {
  name: 'analytics',
  routes(app, ctx) {
    app.get<{ Params: { id: string } }>('/api/events/:id/analytics', async (req) => {
      requireStaff(ctx, req, req.params.id);
      return eventAnalytics(ctx, req.params.id);
    });

    app.get<{ Params: { id: string } }>('/api/events/:id/report.csv', async (req, reply) => {
      const { event } = requireStaff(ctx, req, req.params.id);
      const analytics = eventAnalytics(ctx, req.params.id);
      if (!analytics) throw new HttpError(404, 'Event not found');
      reply.header('content-type', 'text/csv; charset=utf-8');
      reply.header('content-disposition', `attachment; filename="${event.title.replace(/[^\w-]+/g, '_')}-report.csv"`);
      return reportCsv(analytics);
    });

    app.get<{ Params: { id: string } }>('/api/events/:id/summary', async (req): Promise<EventSummary> => {
      const { event } = requireStaff(ctx, req, req.params.id);
      return {
        id: event.id,
        code: event.code,
        title: event.title,
        createdAt: event.createdAt,
        lastActivityAt: event.lastActivityAt,
        pinned: event.pinned,
      };
    });

    app.post<{ Params: { id: string } }>('/api/events/:id/duplicate', { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } }, async (req) => {
      requireStaff(ctx, req, req.params.id, ['admin']);
      const body = z.object({ title: z.string().trim().max(120).optional() }).parse(req.body ?? {});
      const created = duplicateEvent(ctx, req.params.id, body.title);
      if (!created) throw new HttpError(404, 'Event not found');
      return created;
    });
  },
};
