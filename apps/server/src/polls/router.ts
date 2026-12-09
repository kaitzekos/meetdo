import { registerIngestRouter } from '../ingest/service';
import { voteFromChat } from './service';

/** Runs before other routers: a lone "B" during a poll is a vote, not a nomination or a question. */
export function registerPollsRouter(): void {
  registerIngestRouter('polls', voteFromChat, { first: true });
}
