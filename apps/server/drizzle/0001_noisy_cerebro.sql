ALTER TABLE `poll_responses` ADD `hidden` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `polls` ADD `scale` integer DEFAULT 5 NOT NULL;--> statement-breakpoint
ALTER TABLE `polls` ADD `hide_results` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `polls` ADD `opened_at` integer;