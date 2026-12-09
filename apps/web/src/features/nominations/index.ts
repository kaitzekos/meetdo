import type { AudiencePanel, PresenterView } from '../../modules/types';
import { NominationsAudience } from './AudiencePanel';
import { NominationsPresenter } from './PresenterView';

export { nominationsAdminTab } from './AdminTab';
export { usePublicBoard } from './hooks';

export const nominationsAudiencePanel: AudiencePanel = { id: 'nominations', order: 30, Component: NominationsAudience };
export const nominationsPresenterView: PresenterView = { module: 'nominations', order: 30, fallback: true, Component: NominationsPresenter };
