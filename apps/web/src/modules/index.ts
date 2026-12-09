import type { AdminTab, AudiencePanel, PresenterView } from './types';
import {
  nominationsAdminTab,
  nominationsAudiencePanel,
  nominationsPresenterView,
} from '../features/nominations';
import { qaAdminTab, qaAudiencePanel, qaPresenterView } from '../features/qa';
import { connectorsAdminTab } from '../features/connectors';
import { settingsAdminTab } from '../features/settings';
import { analyticsAdminTab } from '../features/analytics';
import { pollsAdminTab, pollsAudiencePanel, pollsPresenterView } from '../features/polls';
import { quizAdminTab, quizAudiencePanel, quizPresenterView } from '../features/quiz';

// Each feature adds its entries here. Keep one import line per feature to make merges trivial.
export const adminTabs: AdminTab[] = [
  nominationsAdminTab,
  qaAdminTab,
  pollsAdminTab,
  quizAdminTab,
  connectorsAdminTab,
  analyticsAdminTab,
  settingsAdminTab,
].sort((a, b) => a.order - b.order);

export const audiencePanels: AudiencePanel[] = [
  nominationsAudiencePanel,
  qaAudiencePanel,
  pollsAudiencePanel,
  quizAudiencePanel,
].sort((a, b) => a.order - b.order);

export const presenterViews: PresenterView[] = [
  nominationsPresenterView,
  qaPresenterView,
  pollsPresenterView,
  quizPresenterView,
].sort((a, b) => a.order - b.order);
