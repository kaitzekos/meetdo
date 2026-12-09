import type { AudiencePanel, PresenterView } from '../../modules/types';
import { QuizAudience } from './AudiencePanel';
import { QuizPresenter } from './PresenterView';

export { quizAdminTab } from './AdminTab';

export const quizAudiencePanel: AudiencePanel = { id: 'quiz', order: 20, Component: QuizAudience };
export const quizPresenterView: PresenterView = { module: 'quiz', order: 20, Component: QuizPresenter };
