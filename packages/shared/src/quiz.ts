import { z } from 'zod';

export const quizStates = ['draft', 'lobby', 'question', 'reveal', 'leaderboard', 'finished'] as const;
export type QuizState = (typeof quizStates)[number];

export const quizActions = ['lobby', 'next', 'end', 'leaderboard', 'finish', 'reset'] as const;
export type QuizAction = (typeof quizActions)[number];

export const quizQuestionSchema = z
  .object({
    text: z.string().trim().min(1, 'Write the question.').max(300),
    options: z.array(z.string().trim().min(1, 'Fill in every option or remove it.').max(120)).min(2).max(6),
    correctIndex: z.number().int().min(0),
    timeLimitS: z.number().int().min(5).max(120).default(20),
    multiplier: z.number().int().min(1).max(3).default(1),
  })
  .refine((q) => q.correctIndex < q.options.length, { message: 'Pick the correct option.', path: ['correctIndex'] });
export type QuizQuestionInput = z.input<typeof quizQuestionSchema>;
export type QuizQuestion = z.output<typeof quizQuestionSchema>;

export const quizSaveSchema = z.object({
  title: z.string().trim().min(1).max(120),
  questions: z.array(quizQuestionSchema).max(100),
});

export const nicknameSchema = z.string().trim().min(1, 'Pick a nickname.').max(24, 'Keep it under 24 characters.');

export interface QuizSummary {
  id: string;
  title: string;
  state: QuizState;
  questionCount: number;
}

/** The full quiz for staff, correct answers included. */
export interface QuizDetail extends QuizSummary {
  questions: QuizQuestion[];
}

export interface QuizRankRow {
  rank: number;
  nickname: string;
  score: number;
}

/** What everyone in the room may see. Correct answers appear only once revealed. */
export interface QuizPublic {
  id: string;
  title: string;
  state: QuizState;
  /** Server time when this was sent, so clients can correct their clock for the countdown. */
  now: number;
  /** Index of the current question, -1 before the first. */
  index: number;
  questionCount: number;
  playerCount: number;
  /** The latest nicknames in join order (lobby only). */
  players?: string[];
  question?: { text: string; options: string[]; timeLimitS: number; multiplier: number; endsAt: number };
  answered?: number;
  reveal?: { correctIndex: number; counts: number[] };
  /** Top of the table before and after the latest question, so rank changes can animate. */
  leaderboard?: { previous: QuizRankRow[]; current: QuizRankRow[] };
  /** Final ranking (finished only). */
  final?: QuizRankRow[];
}

/** One player's own view, sent only to their device. */
export interface QuizMe {
  nickname: string;
  score: number;
  rank: number;
  /** Their answer to the current question; points and correct stay null until revealed. */
  answer: { option: number; points: number | null; correct: boolean | null } | null;
}

export interface QuizSync {
  quiz: QuizPublic | null;
  me: QuizMe | null;
}
