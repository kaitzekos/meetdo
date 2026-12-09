import { z } from 'zod';
import { HttpError, requireStaff } from '../../http/auth';
import { isSameComputer } from '../../lib/lanAddresses';
import type { MeetdoModule } from '../types';

const shareSchema = z.object({ action: z.enum(['start', 'stop']) });

/**
 * "Share publicly": an event admin gives this server a free public https address (a Cloudflare quick tunnel), so
 * people anywhere can join without a server or an account. The address is server-wide and lasts until it is stopped.
 */
export const shareModule: MeetdoModule = {
  name: 'share',
  routes(app, ctx) {
    app.post<{ Params: { id: string } }>(
      '/api/events/:id/share',
      { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } },
      async (req) => {
        requireStaff(ctx, req, req.params.id, ['admin']);
        if (!ctx.share)
          throw new HttpError(
            409,
            ctx.config.publicUrl
              ? 'This server already has a public address (PUBLIC_URL).'
              : 'Sharing is turned off on this server (PUBLIC_SHARE=off).',
          );
        // Sharing is server-wide, so it is only for the person at this computer, never for any event admin online.
        if (!isSameComputer(req.ip, req.hostname))
          throw new HttpError(403, 'Share publicly from the computer that meetdo runs on.');
        const { action } = shareSchema.parse(req.body);
        return action === 'start' ? ctx.share.start() : ctx.share.stop();
      },
    );
  },
};
