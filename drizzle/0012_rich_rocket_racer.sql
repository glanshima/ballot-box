ALTER TABLE "elections" ADD COLUMN "voter_pin_pattern" text DEFAULT 'numeric' NOT NULL;--> statement-breakpoint
ALTER TABLE "elections" ADD COLUMN "voter_pin_length" integer DEFAULT 6 NOT NULL;