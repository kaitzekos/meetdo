import type { AudiencePanel } from './types';
import { nominationsAudiencePanel } from '../features/nominations';
import { qaAudiencePanel } from '../features/qa';
import { pollsAudiencePanel } from '../features/polls';
import { quizAudiencePanel } from '../features/quiz';

export const audiencePanels: AudiencePanel[] = [
  nominationsAudiencePanel,
  qaAudiencePanel,
  pollsAudiencePanel,
  quizAudiencePanel,
].sort((a, b) => a.order - b.order);
