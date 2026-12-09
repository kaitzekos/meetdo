import { aiModule } from './ai';
import { analyticsModule } from './analytics';
import { connectorsModule } from './connectors';
import { enterpriseConnectorsModule } from './enterpriseConnectors';
import { eventsModule } from './events';
import { meetingBotModule } from './meetingBot';
import { nominationsModule } from './nominations';
import { pollsModule } from './polls';
import { pullConnectorsModule } from './pullConnectors';
import { qaModule } from './qa';
import { quizModule } from './quiz';
import { shareModule } from './share';
import type { MeetdoModule } from './types';

/**
 * Feature modules, in order. Order matters for ingest routers: modules that consume
 * chat (polls votes, Q&A questions) must register before nominations. Modules that register pull drivers
 * must start before connectorsModule, which resumes enabled connectors on boot.
 */
export const modules: MeetdoModule[] = [
  eventsModule,
  pullConnectorsModule,
  enterpriseConnectorsModule,
  meetingBotModule(),
  connectorsModule,
  aiModule,
  qaModule,
  pollsModule,
  quizModule,
  nominationsModule,
  analyticsModule,
  shareModule,
];
