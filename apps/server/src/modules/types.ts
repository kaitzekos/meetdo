import type { FastifyInstance } from 'fastify';
import type { Server, Socket } from 'socket.io';
import type { AppContext, Role } from '../context';

export interface SocketSession {
  eventId: string;
  deviceId: string;
  role: Role | null;
}

/**
 * A feature module (nominations, Q&A, polls, quiz, connectors...).
 * Modules add HTTP routes, socket handlers and ingest routers without touching each other.
 */
export interface MeetdoModule {
  name: string;
  routes?(app: FastifyInstance, ctx: AppContext): void | Promise<void>;
  socket?(socket: Socket, session: SocketSession, ctx: AppContext, io: Server): void;
  /** Data sent to a client right after it joins (keyed by module name). */
  snapshot?(ctx: AppContext, session: SocketSession): unknown;
  start?(ctx: AppContext): void | Promise<void>;
}
