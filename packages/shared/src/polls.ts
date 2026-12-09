export const pollTypes = ['multiple_choice', 'word_cloud', 'rating', 'open_text'] as const;
export type PollType = (typeof pollTypes)[number];
export type PollState = 'draft' | 'open' | 'closed';

export const MAX_POLL_OPTIONS = 10;
export const MAX_WORDS_PER_DEVICE = 3;

/** A, B, C... for option 0, 1, 2. */
export const optionLetter = (index: number) => String.fromCharCode(65 + index);

export type PollResults =
  | { type: 'multiple_choice'; counts: number[] }
  | { type: 'word_cloud'; words: { word: string; count: number }[] }
  /** counts[0] is score 1. */
  | { type: 'rating'; counts: number[]; average: number | null }
  /** Newest first. `hidden` only appears for staff. */
  | { type: 'open_text'; responses: { id: string; text: string; hidden?: boolean }[] };

export interface PollSummary {
  id: string;
  type: PollType;
  title: string;
  options: string[];
  multiSelect: boolean;
  scale: number;
  hideResults: boolean;
  state: PollState;
  /** Distinct devices and chat senders who answered. */
  respondents: number;
  /** Null on audience screens while results are hidden. */
  results: PollResults | null;
}

/** What one device has sent to a poll. */
export interface PollAnswer {
  choices?: number[];
  words?: string[];
  rating?: number;
  text?: string;
}

export interface PollsAudienceSnapshot {
  polls: PollSummary[];
  mine: Record<string, PollAnswer>;
}
