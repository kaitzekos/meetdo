import type { AdminTab, AudiencePanel, PresenterView } from './types';
import { nominationsAdminTab, nominationsAudiencePanel, nominationsPresenterView } from '../features/nominations';
import { qaAdminTab, qaAudiencePanel, qaPresenterView } from '../features/qa';
import { connectorsAdminTab } from '../features/connectors';
import { settingsAdminTab } from '../features/settings';
import { analyticsAdminTab } from '../features/analytics';

// Each feature adds its entries here. Keep one import line per feature to make merges trivial.
export const adminTabs: AdminTab[] = [nominationsAdminTab, qaAdminTab, connectorsAdminTab, analyticsAdminTab, settingsAdminTab].sort((a, b) => a.order - b.order);

export const audiencePanels: AudiencePanel[] = [nominationsAudiencePanel, qaAudiencePanel].sort((a, b) => a.order - b.order);

export const presenterViews: PresenterView[] = [nominationsPresenterView, qaPresenterView].sort((a, b) => a.order - b.order);
