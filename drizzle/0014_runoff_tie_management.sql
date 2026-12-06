CREATE TABLE "runoff_participants" (
	"runoff_round_id" uuid NOT NULL,
	"voter_id" uuid NOT NULL,
	"token_hash" text NOT NULL,
	"token_enc" text NOT NULL,
	"has_voted" boolean DEFAULT false NOT NULL,
	"voted_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "runoff_participants_runoff_round_id_voter_id_pk" PRIMARY KEY("runoff_round_id","voter_id"),
	CONSTRAINT "runoff_participants_token_hash_unique" UNIQUE("token_hash")
);
--> statement-breakpoint
CREATE TABLE "runoff_rounds" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tie_resolution_id" uuid NOT NULL,
	"election_id" uuid NOT NULL,
	"round_number" integer NOT NULL,
	"eligibility" text NOT NULL,
	"opens_at" timestamp with time zone NOT NULL,
	"closes_at" timestamp with time zone NOT NULL,
	"instructions" text,
	"eligible_voter_count" integer NOT NULL,
	"status" text DEFAULT 'scheduled' NOT NULL,
	"created_by" text NOT NULL,
	"closed_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "runoff_round_number_uq" UNIQUE("tie_resolution_id","round_number")
);
--> statement-breakpoint
CREATE TABLE "tie_resolutions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"election_id" uuid NOT NULL,
	"position" text NOT NULL,
	"seats" integer DEFAULT 1 NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"resolution_method" text,
	"tied_option_ids" jsonb NOT NULL,
	"fixed_winner_option_ids" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"winner_option_ids" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"reason" text,
	"created_by" text NOT NULL,
	"approved_by" text,
	"approved_at" timestamp with time zone,
	"published_by" text,
	"published_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "ballots" ADD COLUMN "runoff_round_id" uuid;--> statement-breakpoint
ALTER TABLE "elections" ADD COLUMN "position_seats" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "runoff_participants" ADD CONSTRAINT "runoff_participants_runoff_round_id_runoff_rounds_id_fk" FOREIGN KEY ("runoff_round_id") REFERENCES "public"."runoff_rounds"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "runoff_participants" ADD CONSTRAINT "runoff_participants_voter_id_voters_id_fk" FOREIGN KEY ("voter_id") REFERENCES "public"."voters"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "runoff_rounds" ADD CONSTRAINT "runoff_rounds_tie_resolution_id_tie_resolutions_id_fk" FOREIGN KEY ("tie_resolution_id") REFERENCES "public"."tie_resolutions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "runoff_rounds" ADD CONSTRAINT "runoff_rounds_election_id_elections_id_fk" FOREIGN KEY ("election_id") REFERENCES "public"."elections"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tie_resolutions" ADD CONSTRAINT "tie_resolutions_election_id_elections_id_fk" FOREIGN KEY ("election_id") REFERENCES "public"."elections"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "runoff_participants_token_idx" ON "runoff_participants" USING btree ("token_hash");--> statement-breakpoint
CREATE INDEX "runoff_round_election_idx" ON "runoff_rounds" USING btree ("election_id");--> statement-breakpoint
CREATE INDEX "tie_resolutions_election_idx" ON "tie_resolutions" USING btree ("election_id");--> statement-breakpoint
CREATE UNIQUE INDEX "tie_resolutions_active_position_uq" ON "tie_resolutions" USING btree ("election_id","position") WHERE "tie_resolutions"."status" IN ('pending','runoff');--> statement-breakpoint
CREATE INDEX "ballots_runoff_round_idx" ON "ballots" USING btree ("runoff_round_id");