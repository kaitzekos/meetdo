import { index, integer, primaryKey, real, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';

const id = () => text('id').primaryKey();
const createdAt = () => integer('created_at').notNull();

export const events = sqliteTable('events', {
  id: id(),
  code: text('code').notNull().unique(),
  title: text('title').notNull(),
  adminTokenHash: text('admin_token_hash').notNull(),
  operatorTokenHash: text('operator_token_hash').notNull(),
  /** JSON: EventSettings */
  settings: text('settings').notNull().default('{}'),
  pinned: integer('pinned', { mode: 'boolean' }).notNull().default(false),
  activeItem: text('active_item'),
  createdAt: createdAt(),
  lastActivityAt: integer('last_activity_at').notNull(),
});

export const questions = sqliteTable(
  'questions',
  {
    id: id(),
    eventId: text('event_id').notNull().references(() => events.id, { onDelete: 'cascade' }),
    deviceId: text('device_id').notNull(),
    authorName: text('author_name'),
    text: text('text').notNull(),
    status: text('status', { enum: ['pending', 'live', 'answered', 'hidden'] }).notNull(),
    pinned: integer('pinned', { mode: 'boolean' }).notNull().default(false),
    source: text('source').notNull().default('meetdo'),
    createdAt: createdAt(),
  },
  (t) => [index('questions_event_idx').on(t.eventId)],
);

export const questionVotes = sqliteTable(
  'question_votes',
  {
    questionId: text('question_id').notNull().references(() => questions.id, { onDelete: 'cascade' }),
    deviceId: text('device_id').notNull(),
  },
  (t) => [primaryKey({ columns: [t.questionId, t.deviceId] })],
);

export const replies = sqliteTable('replies', {
  id: id(),
  questionId: text('question_id').notNull().references(() => questions.id, { onDelete: 'cascade' }),
  text: text('text').notNull(),
  createdAt: createdAt(),
});

export const polls = sqliteTable(
  'polls',
  {
    id: id(),
    eventId: text('event_id').notNull().references(() => events.id, { onDelete: 'cascade' }),
    type: text('type', { enum: ['multiple_choice', 'word_cloud', 'rating', 'open_text'] }).notNull(),
    title: text('title').notNull(),
    /** JSON string[] (multiple choice options) */
    options: text('options').notNull().default('[]'),
    multiSelect: integer('multi_select', { mode: 'boolean' }).notNull().default(false),
    /** Rating polls: the top of the scale (5 or 10). */
    scale: integer('scale').notNull().default(5),
    /** Keep results off audience screens until the poll closes. */
    hideResults: integer('hide_results', { mode: 'boolean' }).notNull().default(false),
    openedAt: integer('opened_at'),
    state: text('state', { enum: ['draft', 'open', 'closed'] }).notNull().default('draft'),
    position: integer('position').notNull().default(0),
    createdAt: createdAt(),
  },
  (t) => [index('polls_event_idx').on(t.eventId)],
);

export const pollResponses = sqliteTable(
  'poll_responses',
  {
    id: id(),
    pollId: text('poll_id').notNull().references(() => polls.id, { onDelete: 'cascade' }),
    deviceId: text('device_id').notNull(),
    /** JSON: number[] (option indexes) | string (text) | number (rating) */
    value: text('value').notNull(),
    /** Open text: hidden by staff. */
    hidden: integer('hidden', { mode: 'boolean' }).notNull().default(false),
    createdAt: createdAt(),
  },
  (t) => [index('poll_responses_poll_device_idx').on(t.pollId, t.deviceId)],
);

export const quizzes = sqliteTable('quizzes', {
  id: id(),
  eventId: text('event_id').notNull().references(() => events.id, { onDelete: 'cascade' }),
  title: text('title').notNull(),
  state: text('state', { enum: ['draft', 'lobby', 'question', 'reveal', 'leaderboard', 'finished'] }).notNull().default('draft'),
  currentIndex: integer('current_index').notNull().default(-1),
  questionStartedAt: integer('question_started_at'),
  createdAt: createdAt(),
});

export const quizQuestions = sqliteTable('quiz_questions', {
  id: id(),
  quizId: text('quiz_id').notNull().references(() => quizzes.id, { onDelete: 'cascade' }),
  text: text('text').notNull(),
  /** JSON string[] */
  options: text('options').notNull(),
  correctIndex: integer('correct_index').notNull(),
  timeLimitS: integer('time_limit_s').notNull().default(20),
  multiplier: integer('multiplier').notNull().default(1),
  position: integer('position').notNull(),
});

export const quizPlayers = sqliteTable(
  'quiz_players',
  {
    quizId: text('quiz_id').notNull().references(() => quizzes.id, { onDelete: 'cascade' }),
    deviceId: text('device_id').notNull(),
    nickname: text('nickname').notNull(),
    score: integer('score').notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.quizId, t.deviceId] })],
);

export const quizAnswers = sqliteTable(
  'quiz_answers',
  {
    questionId: text('question_id').notNull().references(() => quizQuestions.id, { onDelete: 'cascade' }),
    deviceId: text('device_id').notNull(),
    option: integer('option').notNull(),
    answeredAt: integer('answered_at').notNull(),
    /** Time from question start to this answer; breaks score ties. */
    elapsedMs: integer('elapsed_ms').notNull().default(0),
    points: integer('points').notNull(),
  },
  (t) => [primaryKey({ columns: [t.questionId, t.deviceId] })],
);

export const nominationRounds = sqliteTable(
  'nomination_rounds',
  {
    id: id(),
    eventId: text('event_id').notNull().references(() => events.id, { onDelete: 'cascade' }),
    category: text('category').notNull(),
    state: text('state', { enum: ['draft', 'open', 'paused', 'closed', 'locked'] }).notNull().default('draft'),
    openedAt: integer('opened_at'),
    /** Start of the current open window; reset on every reopen so chat sent while closed never counts. */
    windowStart: integer('window_start'),
    closedAt: integer('closed_at'),
    position: integer('position').notNull().default(0),
    createdAt: createdAt(),
  },
  (t) => [index('rounds_event_idx').on(t.eventId)],
);

export const nominees = sqliteTable(
  'nominees',
  {
    id: id(),
    roundId: text('round_id').notNull().references(() => nominationRounds.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    createdAt: createdAt(),
  },
  (t) => [index('nominees_round_idx').on(t.roundId)],
);

export const nomineeAliases = sqliteTable(
  'nominee_aliases',
  {
    id: id(),
    nomineeId: text('nominee_id').notNull().references(() => nominees.id, { onDelete: 'cascade' }),
    alias: text('alias').notNull(),
    source: text('source', { enum: ['preload', 'merge', 'ai', 'operator'] }).notNull(),
  },
  (t) => [index('aliases_nominee_idx').on(t.nomineeId)],
);

export const rawMessages = sqliteTable(
  'raw_messages',
  {
    id: id(),
    eventId: text('event_id').notNull().references(() => events.id, { onDelete: 'cascade' }),
    connector: text('connector').notNull(),
    dedupeKey: text('dedupe_key').notNull(),
    senderKey: text('sender_key').notNull(),
    senderName: text('sender_name').notNull(),
    senderEmail: text('sender_email'),
    identityStrength: text('identity_strength', { enum: ['id', 'email', 'name'] }).notNull(),
    text: text('text').notNull(),
    sentAt: integer('sent_at').notNull(),
    receivedAt: integer('received_at').notNull(),
  },
  (t) => [
    uniqueIndex('raw_messages_dedupe_idx').on(t.eventId, t.connector, t.dedupeKey),
    index('raw_messages_event_time_idx').on(t.eventId, t.receivedAt),
  ],
);

export const submissions = sqliteTable(
  'submissions',
  {
    id: id(),
    rawMessageId: text('raw_message_id').notNull().references(() => rawMessages.id, { onDelete: 'cascade' }),
    roundId: text('round_id').notNull().references(() => nominationRounds.id, { onDelete: 'cascade' }),
    status: text('status', { enum: ['pending', 'valid', 'ignored', 'ambiguous', 'removed'] }).notNull(),
    nomineeId: text('nominee_id').references(() => nominees.id, { onDelete: 'set null' }),
    candidate: text('candidate'),
    suggestedName: text('suggested_name'),
    confidence: real('confidence').notNull().default(0),
    reason: text('reason').notNull().default(''),
    decidedBy: text('decided_by', { enum: ['rule', 'ai', 'operator', 'none'] }).notNull().default('none'),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex('submissions_message_round_idx').on(t.rawMessageId, t.roundId),
    index('submissions_round_status_idx').on(t.roundId, t.status),
  ],
);

export const connectors = sqliteTable(
  'connectors',
  {
    id: id(),
    eventId: text('event_id').notNull().references(() => events.id, { onDelete: 'cascade' }),
    kind: text('kind').notNull(),
    label: text('label').notNull().default(''),
    /** AES-GCM encrypted JSON config (secrets). */
    config: text('config').notNull(),
    /** Random token used by push connectors (webhooks, extension) to authenticate. */
    ingestTokenHash: text('ingest_token_hash'),
    enabled: integer('enabled', { mode: 'boolean' }).notNull().default(true),
    lastMessageAt: integer('last_message_at'),
    status: text('status').notNull().default('idle'),
    statusDetail: text('status_detail'),
    createdAt: createdAt(),
  },
  (t) => [index('connectors_event_idx').on(t.eventId)],
);
