import { aiModule } from './ai';
import { connectorsModule } from './connectors';
import { eventsModule } from './events';
import { nominationsModule } from './nominations';
import { pullConnectorsModule } from './pullConnectors';
import type { MeetdoModule } from './types';

/**
 * Feature modules, in order. Order matters for ingest routers: modules that consume
 * chat (polls votes, Q&A questions) must register before nominations.
 * pullConnectors registers its drivers in start(), so it must come before connectors, which resumes them.
 */
export const modules: MeetdoModule[] = [eventsModule, pullConnectorsModule, connectorsModule, aiModule, nominationsModule];
