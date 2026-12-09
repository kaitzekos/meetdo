import { ClaudeMatcher } from '../../ai/matcher';
import { setAiQueue } from '../../nominations/service';
import type { MeetdoModule } from '../types';

export const aiModule: MeetdoModule = {
  name: 'ai',
  start(ctx) {
    if (ctx.config.aiEnabled) {
      setAiQueue(new ClaudeMatcher(ctx));
      console.log(`[ai] name matching on (${ctx.config.anthropicModel})`);
    } else console.log('[ai] name matching off (set ANTHROPIC_API_KEY to enable); using rules only');
  },
};
