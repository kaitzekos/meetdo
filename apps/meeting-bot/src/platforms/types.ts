import type { BotState, NormalizedChatMessage } from '@meetdo/shared';
import type { Page } from 'playwright';
import type { Job } from '../job.ts';

export interface BotContext {
  page: Page;
  job: Job;
  /** Aborts when meetdo removes the bot or the worker shuts down. */
  signal: AbortSignal;
  report(state: BotState, detail?: string): Promise<void>;
  /** Chat read from the meeting, already in the ingest shape. */
  chat(messages: NormalizedChatMessage[]): void;
  log(line: string): void;
  /** How long the host has to let the bot in. */
  admitTimeoutMs: number;
}

/**
 * One meeting platform's join steps. join() resolves once the bot is in and reading chat (it reports
 * `waiting` itself while in a lobby) and throws BotRefused when the meeting turns it away. stay()
 * resolves with a plain sentence when the bot is no longer in the meeting.
 */
export interface Platform {
  join(ctx: BotContext): Promise<void>;
  stay(ctx: BotContext): Promise<string>;
}
