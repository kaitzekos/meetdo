import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { activeItemSchema, createEventSchema } from '@meetdo/shared';
import { events } from '../../db/schema';
import {
  createEvent,
  deleteEvent,
  getEventByCode,
  readActiveItem,
  readSettings,
  resetOperatorToken,
  setActiveItem,
  toPublic,
  updateSettings,
} from '../../events/service';
import { HttpError, requireStaff } from '../../http/auth';
import { safeEqualHash, sha256 } from '../../lib/crypto';
import { missLimiter } from '../../http/missLimiter';
import { isLocalRequest, isSameComputer, lanAddresses } from '../../lib/lanAddresses';
import type { MeetdoModule } from '../types';

const settingsPatch = z
  .object({
    qaModeration: z.boolean(),
    requireName: z.boolean(),
    chatToQa: z.boolean(),
    chatToPolls: z.boolean(),
    audienceNominations: z.boolean(),
  })
  .partial();

/** Wrong codes per IP. Right codes get a high limit, since a whole room may join from one venue Wi-Fi. */
const codeMisses = missLimiter(30, 10 * 60_000);

export const eventsModule: MeetdoModule = {
  name: 'events',
  routes(app, ctx) {
    app.post('/api/events', { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } }, async (req) => {
      const body = createEventSchema.parse(req.body);
      // Constant-time, so response timing does not give the password away a character at a time.
      if (
        ctx.config.createPassword &&
        !safeEqualHash(body.password ?? '', sha256(ctx.config.createPassword))
      )
        throw new HttpError(401, 'This server needs a password to create events.');
      return createEvent(ctx, body.title);
    });

    app.get('/api/server', async (req) => {
      // PUBLIC_URL, or the "Share publicly" address while sharing is on.
      const publicUrl = ctx.config.publicUrl ?? ctx.share?.url ?? null;
      return {
        createPasswordRequired: Boolean(ctx.config.createPassword),
        aiMatching: ctx.config.aiEnabled,
        publicUrl,
        // Only for a host on this same computer using localhost, so the join link can point phones at the Wi-Fi address.
        lanAddresses: !publicUrl && isLocalRequest(req.ip, req.hostname) ? lanAddresses() : [],
        // Only the person at this computer can share, so only they see the button.
        share: ctx.share && isSameComputer(req.ip, req.hostname) ? ctx.share.state : null,
      };
    });

    app.get<{ Params: { code: string } }>('/api/events/by-code/:code', { config: { rateLimit: { max: 600, timeWindow: '1 minute' } } }, async (req) => {
      if (codeMisses.blocked(req.ip, ctx.now())) throw new HttpError(429, 'Too many wrong codes from this network. Wait a few minutes and try again.');
      const event = getEventByCode(ctx, req.params.code.replace(/\D/g, ''));
      if (!event) {
        codeMisses.miss(req.ip, ctx.now());
        throw new HttpError(404, 'No event with that code. Check the number and try again.');
      }
      return { event: toPublic(event), settings: readSettings(event) };
    });

    app.get<{ Params: { id: string } }>('/api/events/:id/session', async (req) => {
      const { event, role } = requireStaff(ctx, req, req.params.id);
      return { event: toPublic(event), role, settings: readSettings(event), activeItem: readActiveItem(event), pinned: event.pinned };
    });

    app.patch<{ Params: { id: string } }>('/api/events/:id/settings', async (req) => {
      requireStaff(ctx, req, req.params.id, ['admin']);
      return updateSettings(ctx, req.params.id, settingsPatch.parse(req.body));
    });

    app.patch<{ Params: { id: string } }>('/api/events/:id', async (req) => {
      requireStaff(ctx, req, req.params.id, ['admin']);
      const body = z.object({ title: z.string().trim().min(1).max(120).optional(), pinned: z.boolean().optional() }).parse(req.body);
      ctx.db.update(events).set(body).where(eq(events.id, req.params.id)).run();
      return { ok: true };
    });

    /** Staff choose what the presenter screen shows. Modules validate their own ids when they render. */
    app.put<{ Params: { id: string } }>('/api/events/:id/active', async (req) => {
      requireStaff(ctx, req, req.params.id);
      const item = activeItemSchema.parse(req.body ?? null);
      setActiveItem(ctx, req.params.id, item);
      return { ok: true, activeItem: item };
    });

    /** Admin only: issue a new operator link (also how an admin on another device gets one to share). */
    app.post<{ Params: { id: string } }>('/api/events/:id/operator-link', async (req) => {
      requireStaff(ctx, req, req.params.id, ['admin']);
      return { operatorToken: resetOperatorToken(ctx, req.params.id) };
    });

    app.delete<{ Params: { id: string } }>('/api/events/:id', async (req) => {
      requireStaff(ctx, req, req.params.id, ['admin']);
      deleteEvent(ctx, req.params.id);
      return { ok: true };
    });
  },
};
