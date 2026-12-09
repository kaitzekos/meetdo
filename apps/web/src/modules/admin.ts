import type { AdminTab } from './types';
import { nominationsAdminTab } from '../features/nominations';
import { qaAdminTab } from '../features/qa';
import { connectorsAdminTab } from '../features/connectors';
import { settingsAdminTab } from '../features/settings';
import { analyticsAdminTab } from '../features/analytics';
import { pollsAdminTab } from '../features/polls';
import { quizAdminTab } from '../features/quiz';

// Each feature adds its entries here. Keep one import line per feature to make merges trivial.
// Admin, audience and presenter lists live in separate files so phones never download dashboard code.
export const adminTabs: AdminTab[] = [
  nominationsAdminTab,
  qaAdminTab,
  pollsAdminTab,
  quizAdminTab,
  connectorsAdminTab,
  analyticsAdminTab,
  settingsAdminTab,
].sort((a, b) => a.order - b.order);
