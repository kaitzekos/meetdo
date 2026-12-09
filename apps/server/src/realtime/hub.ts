import type { Server as HttpServer } from 'node:http';
import { Server } from 'socket.io';
import { z } from 'zod';
import type { AppContext, Broadcaster } from '../context';
import { getEvent, markActive, roleFor, readActiveItem, readSettings, toPublic } from '../events/service';
import type { MeetdoModule, SocketSession } from '../modules/types';
import { burstGuard } from './burstGuard';

const handshake = z.object({
  eventId: z.string().min(1).max(64),
  // Letters, digits, _ and - only, so an audience device can never pose as a chat sender ("chat:name:...").
  deviceId: z.string().regex(/^[A-Za-z0-9_-]{8,64}$/),
  token: z.string().max(200).optional().nullable(),
});

export function createHub(httpServer: HttpServer, getCtx: () => AppContext, modules: MeetdoModule[], corsOrigin: string | boolean) {
  const io = new Server(httpServer, {
    cors: corsOrigin ? { origin: corsOrigin } : undefined,
    maxHttpBufferSize: 256 * 1024,
    connectionStateRecovery: { maxDisconnectionDuration: 2 * 60_000 },
  });

  const bus: Broadcaster = {
    toEvent: (eventId, type, payload) => io.to(`event:${eventId}`).emit(type, payload),
    toStaff: (eventId, type, payload) => io.to(`staff:${eventId}`).emit(type, payload),
    disconnectStaff: (eventId) => io.in(`staff:${eventId}`).disconnectSockets(true),
  };

  const presenceTimers = new Map<string, ReturnType<typeof setTimeout>>();
  const announcePresence = (eventId: string) => {
    if (presenceTimers.has(eventId)) return;
    presenceTimers.set(
      eventId,
      setTimeout(async () => {
        presenceTimers.delete(eventId);
        const sockets = await io.in(`event:${eventId}`).fetchSockets();
        bus.toStaff(eventId, 'presence', { connected: new Set(sockets.map((s) => (s.data as SocketSession).deviceId)).size });
      }, 500),
    );
  };

  const snapshotFor = (session: SocketSession) => {
    const ctx = getCtx();
    const event = getEvent(ctx, session.eventId);
    if (!event) return null;
    const modulesData: Record<string, unknown> = {};
    for (const m of modules) {
      if (!m.snapshot) continue;
      try {
        const data = m.snapshot(ctx, session);
        if (data !== undefined) modulesData[m.name] = data;
      } catch (err) {
        console.error(`[hub] snapshot ${m.name} failed`, err);
      }
    }
    return { event: toPublic(event), settings: readSettings(event), activeItem: readActiveItem(event), role: session.role, modules: modulesData };
  };

  io.use((socket, next) => {
    const parsed = handshake.safeParse(socket.handshake.auth);
    if (!parsed.success) return next(new Error('bad-handshake'));
    const event = getEvent(getCtx(), parsed.data.eventId);
    if (!event) return next(new Error('event-not-found'));
    const role = roleFor(event, parsed.data.token ?? null);
    if (parsed.data.token && !role) return next(new Error('bad-token'));
    markActive(getCtx(), event);
    socket.data = { eventId: event.id, deviceId: parsed.data.deviceId, role } satisfies SocketSession;
    next();
  });

  io.on('connection', (socket) => {
    const session = socket.data as SocketSession;
    socket.join(`event:${session.eventId}`);
    if (session.role) socket.join(`staff:${session.eventId}`);
    socket.emit('hello', snapshotFor(session));
    // Snapshots are the heaviest read. Normal clients always get a fresh one; a client asking in a burst gets the last.
    const burst = burstGuard();
    let last: ReturnType<typeof snapshotFor> = null;
    socket.on('resync', (ack?: (s: unknown) => void) => {
      if (burst(Date.now()) || !last) last = snapshotFor(session);
      const snap = last;
      if (typeof ack === 'function') ack(snap);
      else socket.emit('hello', snap);
    });
    for (const m of modules) m.socket?.(socket, session, getCtx(), io);
    announcePresence(session.eventId);
    socket.on('disconnect', () => announcePresence(session.eventId));
  });

  return { io, bus };
}
