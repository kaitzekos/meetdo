import { z } from 'zod';

export const createEventSchema = z.object({
  title: z.string().trim().min(1).max(120),
  password: z.string().max(200).optional(),
});

export interface EventPublic {
  id: string;
  code: string;
  title: string;
  createdAt: number;
}

export interface CreatedEvent extends EventPublic {
  adminToken: string;
  operatorToken: string;
}

export interface EventSettings {
  qaModeration: boolean;
  requireName: boolean;
  /** Chat messages starting with "Q:" or ending in "?" go to the Q&A queue. */
  chatToQa: boolean;
  /** Single-letter chat replies (A, B, C...) vote in the open multiple-choice poll. */
  chatToPolls: boolean;
  /** Audience members on the meetdo page can submit nominations too. */
  audienceNominations: boolean;
}

/** What the presenter screen and audience page focus on: a module name plus that module's item id. */
export const activeItemSchema = z.object({ module: z.string().min(1).max(40), id: z.string().min(1).max(64) }).nullable();
export type ActiveItem = z.infer<typeof activeItemSchema>;
