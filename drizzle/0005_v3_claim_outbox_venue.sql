CREATE TABLE "message_daily_stats" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"day" date NOT NULL,
	"channel" text NOT NULL,
	"sent_count" integer DEFAULT 0 NOT NULL,
	"otp_sent_count" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "message_daily_stats_day_channel_uq" UNIQUE("day","channel")
);
--> statement-breakpoint
CREATE TABLE "message_outbox" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"election_id" uuid NOT NULL,
	"voter_id" uuid,
	"channels_tried" text[] DEFAULT '{}'::text[] NOT NULL,
	"type" text NOT NULL,
	"channel" text NOT NULL,
	"to_address" text NOT NULL,
	"subject" text,
	"template_key" text NOT NULL,
	"payload" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"status" text DEFAULT 'queued' NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"last_error" text,
	"provider_id" text,
	"scheduled_for" timestamp with time zone DEFAULT now() NOT NULL,
	"sent_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"idempotency_key" text NOT NULL,
	CONSTRAINT "message_outbox_idempotency_key_unique" UNIQUE("idempotency_key")
);
--> statement-breakpoint
CREATE TABLE "presence_overrides" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"election_id" uuid NOT NULL,
	"voter_id" uuid NOT NULL,
	"granted_by" uuid NOT NULL,
	"reason" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"used_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "vote_claim_otps" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"election_id" uuid NOT NULL,
	"identifier_hash" text NOT NULL,
	"channel" text NOT NULL,
	"code_hash" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"consumed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "voters" DROP CONSTRAINT "voters_election_email_uq";--> statement-breakpoint
ALTER TABLE "voters" ALTER COLUMN "email" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "election_admins" ADD COLUMN "can_distribute_access_codes" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "election_admins" ADD COLUMN "granted_by" uuid;--> statement-breakpoint
ALTER TABLE "elections" ADD COLUMN "shared_voting_enabled" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "elections" ADD COLUMN "allow_otp" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "elections" ADD COLUMN "delivery_channels" text[] DEFAULT '{email}'::text[] NOT NULL;--> statement-breakpoint
ALTER TABLE "elections" ADD COLUMN "blind_code_delivery" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "elections" ADD COLUMN "voting_location" text DEFAULT 'anywhere' NOT NULL;--> statement-breakpoint
ALTER TABLE "elections" ADD COLUMN "venue_name" text;--> statement-breakpoint
ALTER TABLE "elections" ADD COLUMN "venue_lat" double precision;--> statement-breakpoint
ALTER TABLE "elections" ADD COLUMN "venue_lng" double precision;--> statement-breakpoint
ALTER TABLE "elections" ADD COLUMN "venue_radius_m" integer DEFAULT 150;--> statement-breakpoint
ALTER TABLE "elections" ADD COLUMN "require_geofence" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "elections" ADD COLUMN "venue_secret_enc" text;--> statement-breakpoint
ALTER TABLE "elections" ADD COLUMN "public_vote_token_hash" text;--> statement-breakpoint
ALTER TABLE "elections" ADD COLUMN "public_vote_token_enc" text;--> statement-breakpoint
ALTER TABLE "elections" ADD COLUMN "public_token_version" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "options" ADD COLUMN "candidate_email" text;--> statement-breakpoint
ALTER TABLE "voters" ADD COLUMN "phone" text;--> statement-breakpoint
ALTER TABLE "voters" ADD COLUMN "access_code_hash" text;--> statement-breakpoint
ALTER TABLE "voters" ADD COLUMN "access_code_set_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "voters" ADD COLUMN "code_failed_attempts" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "voters" ADD COLUMN "code_locked_until" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "voters" ADD COLUMN "code_lockouts" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "voters" ADD COLUMN "delivery_status" text DEFAULT 'none' NOT NULL;--> statement-breakpoint
ALTER TABLE "message_outbox" ADD CONSTRAINT "message_outbox_election_id_elections_id_fk" FOREIGN KEY ("election_id") REFERENCES "public"."elections"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "message_outbox" ADD CONSTRAINT "message_outbox_voter_id_voters_id_fk" FOREIGN KEY ("voter_id") REFERENCES "public"."voters"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "presence_overrides" ADD CONSTRAINT "presence_overrides_election_id_elections_id_fk" FOREIGN KEY ("election_id") REFERENCES "public"."elections"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "presence_overrides" ADD CONSTRAINT "presence_overrides_voter_id_voters_id_fk" FOREIGN KEY ("voter_id") REFERENCES "public"."voters"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vote_claim_otps" ADD CONSTRAINT "vote_claim_otps_election_id_elections_id_fk" FOREIGN KEY ("election_id") REFERENCES "public"."elections"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "message_outbox_status_scheduled_idx" ON "message_outbox" USING btree ("status","scheduled_for");--> statement-breakpoint
CREATE INDEX "message_outbox_election_idx" ON "message_outbox" USING btree ("election_id");--> statement-breakpoint
CREATE INDEX "vote_claim_otps_election_identifier_idx" ON "vote_claim_otps" USING btree ("election_id","identifier_hash");--> statement-breakpoint
CREATE UNIQUE INDEX "voters_election_email_uq" ON "voters" USING btree ("election_id","email") WHERE "voters"."email" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "voters_election_phone_uq" ON "voters" USING btree ("election_id","phone") WHERE "voters"."phone" is not null;--> statement-breakpoint
ALTER TABLE "elections" ADD CONSTRAINT "elections_public_vote_token_hash_unique" UNIQUE("public_vote_token_hash");--> statement-breakpoint
ALTER TABLE "voters" ADD CONSTRAINT "voters_email_or_phone" CHECK ("voters"."email" is not null or "voters"."phone" is not null);