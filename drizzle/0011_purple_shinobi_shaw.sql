ALTER TABLE "elections" ADD COLUMN "pin_setup_before_open" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "voters" ADD COLUMN "voter_pin_hash" text;--> statement-breakpoint
ALTER TABLE "voters" ADD COLUMN "voter_pin_set_at" timestamp with time zone;