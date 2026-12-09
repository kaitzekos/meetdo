ALTER TABLE `quiz_answers` ADD `elapsed_ms` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `quiz_questions` ADD `multiplier` integer DEFAULT 1 NOT NULL;