import { registerIngestRouter } from '../ingest/service';
import { submitFromMessage } from './service';

export function registerNominationsRouter(): void {
  registerIngestRouter('nominations', (ctx, event, msg) => submitFromMessage(ctx, event.id, msg));
}
