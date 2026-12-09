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
