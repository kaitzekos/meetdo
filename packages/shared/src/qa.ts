export const questionStatuses = ['pending', 'live', 'answered', 'hidden'] as const;
export type QuestionStatus = (typeof questionStatuses)[number];

export interface Question {
  id: string;
  text: string;
  /** Null when asked anonymously. */
  authorName: string | null;
  status: QuestionStatus;
  /** The one starred question of the event; it fills the presenter screen. */
  pinned: boolean;
  /** "meetdo" for the audience page, otherwise the chat connector it came from. */
  source: string;
  createdAt: number;
  votes: number;
  /** The host's written answer, shown under the question. */
  reply: string | null;
}

/** What a client gets in its hello snapshot under modules.qa. */
export interface QaSnapshot {
  /** Staff get every question; audience and presenter get live and answered ones. */
  questions: Question[];
  /** Audience only: questions this device has upvoted. */
  voted?: string[];
}
