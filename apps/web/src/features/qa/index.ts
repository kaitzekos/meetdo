import type { AudiencePanel, PresenterView } from '../../modules/types';
import { QaAudience } from './AudiencePanel';
import { QaPresenter } from './PresenterView';

export { qaAdminTab } from './AdminTab';

export const qaAudiencePanel: AudiencePanel = { id: 'qa', order: 40, Component: QaAudience };
export const qaPresenterView: PresenterView = { module: 'qa', order: 40, Component: QaPresenter };
