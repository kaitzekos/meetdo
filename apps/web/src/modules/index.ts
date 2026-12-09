import type { AdminTab, AudiencePanel, PresenterView } from './types';
import { nominationsAdminTab, nominationsAudiencePanel, nominationsPresenterView } from '../features/nominations';
import { connectorsAdminTab } from '../features/connectors';
import { settingsAdminTab } from '../features/settings';

// Each feature adds its entries here. Keep one import line per feature to make merges trivial.
export const adminTabs: AdminTab[] = [nominationsAdminTab, connectorsAdminTab, settingsAdminTab].sort((a, b) => a.order - b.order);

export const audiencePanels: AudiencePanel[] = [nominationsAudiencePanel].sort((a, b) => a.order - b.order);

export const presenterViews: PresenterView[] = [nominationsPresenterView].sort((a, b) => a.order - b.order);
