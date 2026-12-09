import type { AudiencePanel, PresenterView } from '../../modules/types';
import { PollsAudience } from './AudiencePanel';
import { PollsPresenter } from './PresenterView';

export { pollsAdminTab } from './AdminTab';

export const pollsAudiencePanel: AudiencePanel = { id: 'polls', order: 10, Component: PollsAudience };
export const pollsPresenterView: PresenterView = { module: 'polls', order: 20, Component: PollsPresenter };
