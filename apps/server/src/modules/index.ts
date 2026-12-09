import { aiModule } from './ai';
import { connectorsModule } from './connectors';
import { eventsModule } from './events';
import { nominationsModule } from './nominations';
import type { MeetdoModule } from './types';

/**
 * Feature modules, in order. Order matters for ingest routers: modules that consume
 * chat (polls votes, Q&A questions) must register before nominations.
 */
export const modules: MeetdoModule[] = [eventsModule, connectorsModule, aiModule, nominationsModule];
