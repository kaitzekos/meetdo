import type { PresenterView } from './types';
import { nominationsPresenterView } from '../features/nominations';
import { qaPresenterView } from '../features/qa';
import { pollsPresenterView } from '../features/polls';
import { quizPresenterView } from '../features/quiz';

export const presenterViews: PresenterView[] = [
  nominationsPresenterView,
  qaPresenterView,
  pollsPresenterView,
  quizPresenterView,
].sort((a, b) => a.order - b.order);
