import type { FastifyReply, FastifyRequest } from 'fastify';
import type { AppContext, Role } from '../context';
import { getEvent, markActive, roleFor } from '../events/service';

export class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

export function bearer(req: FastifyRequest): string | null {
  const h = req.headers.authorization;
  if (h?.startsWith('Bearer ')) return h.slice(7).trim();
  return null;
}

/** Loads the event and checks the caller's token grants one of the roles. */
export function requireStaff(ctx: AppContext, req: FastifyRequest, eventId: string, roles: Role[] = ['admin', 'operator']) {
  const event = getEvent(ctx, eventId);
  if (!event) throw new HttpError(404, 'Event not found');
  const role = roleFor(event, bearer(req));
  if (!role || !roles.includes(role)) throw new HttpError(role ? 403 : 401, role ? 'Not allowed for your role' : 'Missing or invalid token');
  markActive(ctx, event);
  return { event, role };
}

export function sendError(reply: FastifyReply, err: unknown) {
  const status = (err as { status?: number }).status ?? 500;
  const message = err instanceof Error ? err.message : 'Unexpected error';
  if (status >= 500) console.error(err);
  return reply.code(status).send({ error: status >= 500 ? 'Something went wrong' : message });
}
