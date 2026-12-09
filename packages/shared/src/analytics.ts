import type { RoundState } from './nominations';

/** Chat messages counted into equal time buckets, oldest first. */
export interface MessageSeries {
  /** Epoch ms where the first bucket starts (null when there are no messages). */
  start: number | null;
  /** Bucket width in minutes: 1 for short events, wider for long ones so the chart stays readable. */
  bucketMinutes: number;
  counts: number[];
}

export interface ChatAnalytics {
  messages: number;
  uniqueSenders: number;
  byConnector: { connector: string; messages: number }[];
  /** Unique senders by how they were told apart. */
  identity: { id: number; email: number; name: number };
  series: MessageSeries;
}

export interface RoundAnalytics {
  id: string;
  category: string;
  state: RoundState;
  rawSubmissions: number;
  uniqueParticipants: number;
  validNominations: number;
  /** Who decided each submission (submissions.decided_by); "none" means still waiting. */
  decidedBy: { rule: number; ai: number; operator: number; none: number };
  top: { nomineeId: string; name: string; count: number }[];
}

export interface EventAnalytics {
  event: { id: string; code: string; title: string; createdAt: number; lastActivityAt: number; pinned: boolean };
  generatedAt: number;
  chat: ChatAnalytics;
  rounds: RoundAnalytics[];
  /** Null when the event has no rows of that kind. */
  qa: { questions: number; votes: number; answered: number } | null;
  polls: { polls: number; responses: number } | null;
  quiz: { quizzes: number; players: number } | null;
}

/** Light event details for "Your events" on the home page. */
export interface EventSummary {
  id: string;
  code: string;
  title: string;
  createdAt: number;
  lastActivityAt: number;
  pinned: boolean;
}
