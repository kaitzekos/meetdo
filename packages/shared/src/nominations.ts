import { z } from 'zod';

export const roundStates = ['draft', 'open', 'paused', 'closed', 'locked'] as const;
export type RoundState = (typeof roundStates)[number];

export const submissionStatuses = ['valid', 'ignored', 'ambiguous', 'removed'] as const;
export type SubmissionStatus = (typeof submissionStatuses)[number];

export interface LeaderboardRow {
  nomineeId: string;
  name: string;
  count: number;
}

export interface RoundSummary {
  id: string;
  category: string;
  state: RoundState;
  openedAt: number | null;
  closedAt: number | null;
}

export interface RoundStats {
  rawSubmissions: number;
  uniqueParticipants: number;
  validNominations: number;
  pendingReview: number;
  /** True when some ballots are deduped by display name only (weak identity). */
  weakIdentity: boolean;
}

export interface ReviewItem {
  submissionId: string;
  senderName: string;
  text: string;
  sentAt: number;
  suggestedNomineeId: string | null;
  suggestedName: string | null;
  confidence: number;
  reason: string;
}

export interface NominationsSnapshot {
  round: RoundSummary;
  leaderboard: LeaderboardRow[];
  stats: RoundStats;
  review: ReviewItem[];
}

export const aliasListSchema = z
  .string()
  .max(50_000)
  .describe('One nominee per line: "Canonical Name = alias one, alias two"');

/** One chat message as the operator sees it in the audit list (newest first). */
export interface SubmissionLogItem {
  id: string;
  status: SubmissionStatus | 'pending';
  nomineeId: string | null;
  nomineeName: string;
  candidate: string | null;
  senderName: string;
  identityStrength: 'id' | 'email' | 'name';
  connector: string;
  text: string;
  sentAt: number;
  /** True for the one submission per participant that counts (their latest valid one). */
  counted: boolean;
}
