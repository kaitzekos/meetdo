import { registerIngestRouter } from '../ingest/service';
import { questionFromChat } from './service';

/** Runs before nominations so a chat question is never counted as a nominee. */
export function registerQaRouter(): void {
  registerIngestRouter('qa', questionFromChat, { first: true });
}
