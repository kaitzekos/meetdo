CREATE TABLE `connectors` (
	`id` text PRIMARY KEY NOT NULL,
	`event_id` text NOT NULL,
	`kind` text NOT NULL,
	`label` text DEFAULT '' NOT NULL,
	`config` text NOT NULL,
	`ingest_token_hash` text,
	`enabled` integer DEFAULT true NOT NULL,
	`last_message_at` integer,
	`status` text DEFAULT 'idle' NOT NULL,
	`status_detail` text,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`event_id`) REFERENCES `events`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `connectors_event_idx` ON `connectors` (`event_id`);--> statement-breakpoint
CREATE TABLE `events` (
	`id` text PRIMARY KEY NOT NULL,
	`code` text NOT NULL,
	`title` text NOT NULL,
	`admin_token_hash` text NOT NULL,
	`operator_token_hash` text NOT NULL,
	`settings` text DEFAULT '{}' NOT NULL,
	`pinned` integer DEFAULT false NOT NULL,
	`active_item` text,
	`created_at` integer NOT NULL,
	`last_activity_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `events_code_unique` ON `events` (`code`);--> statement-breakpoint
CREATE TABLE `nomination_rounds` (
	`id` text PRIMARY KEY NOT NULL,
	`event_id` text NOT NULL,
	`category` text NOT NULL,
	`state` text DEFAULT 'draft' NOT NULL,
	`opened_at` integer,
	`closed_at` integer,
	`position` integer DEFAULT 0 NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`event_id`) REFERENCES `events`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `rounds_event_idx` ON `nomination_rounds` (`event_id`);--> statement-breakpoint
CREATE TABLE `nominee_aliases` (
	`id` text PRIMARY KEY NOT NULL,
	`nominee_id` text NOT NULL,
	`alias` text NOT NULL,
	`source` text NOT NULL,
	FOREIGN KEY (`nominee_id`) REFERENCES `nominees`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `aliases_nominee_idx` ON `nominee_aliases` (`nominee_id`);--> statement-breakpoint
CREATE TABLE `nominees` (
	`id` text PRIMARY KEY NOT NULL,
	`round_id` text NOT NULL,
	`name` text NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`round_id`) REFERENCES `nomination_rounds`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `nominees_round_idx` ON `nominees` (`round_id`);--> statement-breakpoint
CREATE TABLE `poll_responses` (
	`id` text PRIMARY KEY NOT NULL,
	`poll_id` text NOT NULL,
	`device_id` text NOT NULL,
	`value` text NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`poll_id`) REFERENCES `polls`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `poll_responses_poll_device_idx` ON `poll_responses` (`poll_id`,`device_id`);--> statement-breakpoint
CREATE TABLE `polls` (
	`id` text PRIMARY KEY NOT NULL,
	`event_id` text NOT NULL,
	`type` text NOT NULL,
	`title` text NOT NULL,
	`options` text DEFAULT '[]' NOT NULL,
	`multi_select` integer DEFAULT false NOT NULL,
	`state` text DEFAULT 'draft' NOT NULL,
	`position` integer DEFAULT 0 NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`event_id`) REFERENCES `events`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `polls_event_idx` ON `polls` (`event_id`);--> statement-breakpoint
CREATE TABLE `question_votes` (
	`question_id` text NOT NULL,
	`device_id` text NOT NULL,
	PRIMARY KEY(`question_id`, `device_id`),
	FOREIGN KEY (`question_id`) REFERENCES `questions`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `questions` (
	`id` text PRIMARY KEY NOT NULL,
	`event_id` text NOT NULL,
	`device_id` text NOT NULL,
	`author_name` text,
	`text` text NOT NULL,
	`status` text NOT NULL,
	`pinned` integer DEFAULT false NOT NULL,
	`source` text DEFAULT 'meetdo' NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`event_id`) REFERENCES `events`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `questions_event_idx` ON `questions` (`event_id`);--> statement-breakpoint
CREATE TABLE `quiz_answers` (
	`question_id` text NOT NULL,
	`device_id` text NOT NULL,
	`option` integer NOT NULL,
	`answered_at` integer NOT NULL,
	`points` integer NOT NULL,
	PRIMARY KEY(`question_id`, `device_id`),
	FOREIGN KEY (`question_id`) REFERENCES `quiz_questions`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `quiz_players` (
	`quiz_id` text NOT NULL,
	`device_id` text NOT NULL,
	`nickname` text NOT NULL,
	`score` integer DEFAULT 0 NOT NULL,
	PRIMARY KEY(`quiz_id`, `device_id`),
	FOREIGN KEY (`quiz_id`) REFERENCES `quizzes`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `quiz_questions` (
	`id` text PRIMARY KEY NOT NULL,
	`quiz_id` text NOT NULL,
	`text` text NOT NULL,
	`options` text NOT NULL,
	`correct_index` integer NOT NULL,
	`time_limit_s` integer DEFAULT 20 NOT NULL,
	`position` integer NOT NULL,
	FOREIGN KEY (`quiz_id`) REFERENCES `quizzes`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `quizzes` (
	`id` text PRIMARY KEY NOT NULL,
	`event_id` text NOT NULL,
	`title` text NOT NULL,
	`state` text DEFAULT 'draft' NOT NULL,
	`current_index` integer DEFAULT -1 NOT NULL,
	`question_started_at` integer,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`event_id`) REFERENCES `events`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `raw_messages` (
	`id` text PRIMARY KEY NOT NULL,
	`event_id` text NOT NULL,
	`connector` text NOT NULL,
	`dedupe_key` text NOT NULL,
	`sender_key` text NOT NULL,
	`sender_name` text NOT NULL,
	`sender_email` text,
	`identity_strength` text NOT NULL,
	`text` text NOT NULL,
	`sent_at` integer NOT NULL,
	`received_at` integer NOT NULL,
	FOREIGN KEY (`event_id`) REFERENCES `events`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `raw_messages_dedupe_idx` ON `raw_messages` (`event_id`,`connector`,`dedupe_key`);--> statement-breakpoint
CREATE INDEX `raw_messages_event_time_idx` ON `raw_messages` (`event_id`,`received_at`);--> statement-breakpoint
CREATE TABLE `replies` (
	`id` text PRIMARY KEY NOT NULL,
	`question_id` text NOT NULL,
	`text` text NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`question_id`) REFERENCES `questions`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `submissions` (
	`id` text PRIMARY KEY NOT NULL,
	`raw_message_id` text NOT NULL,
	`round_id` text NOT NULL,
	`status` text NOT NULL,
	`nominee_id` text,
	`candidate` text,
	`suggested_name` text,
	`confidence` real DEFAULT 0 NOT NULL,
	`reason` text DEFAULT '' NOT NULL,
	`decided_by` text DEFAULT 'none' NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`raw_message_id`) REFERENCES `raw_messages`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`round_id`) REFERENCES `nomination_rounds`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`nominee_id`) REFERENCES `nominees`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX `submissions_message_round_idx` ON `submissions` (`raw_message_id`,`round_id`);--> statement-breakpoint
CREATE INDEX `submissions_round_status_idx` ON `submissions` (`round_id`,`status`);