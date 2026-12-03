CREATE TABLE "election_membership_roles" (
	"election_id" uuid NOT NULL,
	"admin_id" uuid NOT NULL,
	"role" text NOT NULL,
	"assigned_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "election_membership_roles_election_id_admin_id_role_pk" PRIMARY KEY("election_id","admin_id","role")
);
--> statement-breakpoint
CREATE TABLE "eligibility_rules" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"election_id" uuid NOT NULL,
	"label" text NOT NULL,
	"applies_to" text DEFAULT 'all' NOT NULL,
	"required" boolean DEFAULT true NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "membership_otps" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"election_id" uuid NOT NULL,
	"membership_record_id" uuid NOT NULL,
	"participant" text NOT NULL,
	"identifier_hash" text NOT NULL,
	"code_hash" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"consumed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "membership_record_revisions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"election_id" uuid NOT NULL,
	"membership_record_id" uuid NOT NULL,
	"actor_id" uuid,
	"action" text NOT NULL,
	"reason" text,
	"before_data" jsonb,
	"after_data" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "membership_records" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"election_id" uuid NOT NULL,
	"membership_number_enc" text NOT NULL,
	"membership_number_hash" text NOT NULL,
	"full_name" text NOT NULL,
	"email" text,
	"phone" text,
	"status" text DEFAULT 'active' NOT NULL,
	"import_source" text DEFAULT 'manual' NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "membership_records_election_number_uq" UNIQUE("election_id","membership_number_hash")
);
--> statement-breakpoint
ALTER TABLE "nominators" ALTER COLUMN "voter_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "elections" ADD COLUMN "max_candidates_per_nominator" integer;--> statement-breakpoint
ALTER TABLE "elections" ADD COLUMN "voter_verification_method" text DEFAULT 'legacy' NOT NULL;--> statement-breakpoint
ALTER TABLE "elections" ADD COLUMN "nominator_verification_method" text DEFAULT 'legacy' NOT NULL;--> statement-breakpoint
ALTER TABLE "elections" ADD COLUMN "contestant_verification_method" text DEFAULT 'legacy' NOT NULL;--> statement-breakpoint
ALTER TABLE "elections" ADD COLUMN "membership_phone_check" text DEFAULT 'otp' NOT NULL;--> statement-breakpoint
ALTER TABLE "elections" ADD COLUMN "membership_number_format" text DEFAULT 'alphanumeric' NOT NULL;--> statement-breakpoint
ALTER TABLE "elections" ADD COLUMN "membership_number_max_length" integer DEFAULT 32 NOT NULL;--> statement-breakpoint
ALTER TABLE "elections" ADD COLUMN "contestant_eligibility" text DEFAULT 'legacy' NOT NULL;--> statement-breakpoint
ALTER TABLE "nominations" ADD COLUMN "membership_record_id" uuid;--> statement-breakpoint
ALTER TABLE "nominations" ADD COLUMN "candidate_type" text DEFAULT 'legacy' NOT NULL;--> statement-breakpoint
ALTER TABLE "nominators" ADD COLUMN "membership_record_id" uuid;--> statement-breakpoint
ALTER TABLE "nominees" ADD COLUMN "membership_record_id" uuid;--> statement-breakpoint
ALTER TABLE "nominees" ADD COLUMN "candidate_type" text DEFAULT 'legacy' NOT NULL;--> statement-breakpoint
ALTER TABLE "options" ADD COLUMN "membership_record_id" uuid;--> statement-breakpoint
ALTER TABLE "options" ADD COLUMN "candidate_type" text DEFAULT 'legacy' NOT NULL;--> statement-breakpoint
ALTER TABLE "voters" ADD COLUMN "membership_record_id" uuid;--> statement-breakpoint
ALTER TABLE "election_membership_roles" ADD CONSTRAINT "election_membership_roles_election_id_elections_id_fk" FOREIGN KEY ("election_id") REFERENCES "public"."elections"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "election_membership_roles" ADD CONSTRAINT "election_membership_roles_admin_id_admins_id_fk" FOREIGN KEY ("admin_id") REFERENCES "public"."admins"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "election_membership_roles" ADD CONSTRAINT "election_membership_roles_assigned_by_admins_id_fk" FOREIGN KEY ("assigned_by") REFERENCES "public"."admins"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "eligibility_rules" ADD CONSTRAINT "eligibility_rules_election_id_elections_id_fk" FOREIGN KEY ("election_id") REFERENCES "public"."elections"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "membership_otps" ADD CONSTRAINT "membership_otps_election_id_elections_id_fk" FOREIGN KEY ("election_id") REFERENCES "public"."elections"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "membership_otps" ADD CONSTRAINT "membership_otps_membership_record_id_membership_records_id_fk" FOREIGN KEY ("membership_record_id") REFERENCES "public"."membership_records"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "membership_record_revisions" ADD CONSTRAINT "membership_record_revisions_election_id_elections_id_fk" FOREIGN KEY ("election_id") REFERENCES "public"."elections"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "membership_record_revisions" ADD CONSTRAINT "membership_record_revisions_membership_record_id_membership_records_id_fk" FOREIGN KEY ("membership_record_id") REFERENCES "public"."membership_records"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "membership_record_revisions" ADD CONSTRAINT "membership_record_revisions_actor_id_admins_id_fk" FOREIGN KEY ("actor_id") REFERENCES "public"."admins"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "membership_records" ADD CONSTRAINT "membership_records_election_id_elections_id_fk" FOREIGN KEY ("election_id") REFERENCES "public"."elections"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "membership_records" ADD CONSTRAINT "membership_records_created_by_admins_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."admins"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "election_membership_roles_admin_idx" ON "election_membership_roles" USING btree ("admin_id");--> statement-breakpoint
CREATE INDEX "eligibility_rules_election_idx" ON "eligibility_rules" USING btree ("election_id","sort_order");--> statement-breakpoint
CREATE INDEX "membership_otps_scope_idx" ON "membership_otps" USING btree ("election_id","membership_record_id","participant");--> statement-breakpoint
CREATE INDEX "membership_revisions_record_idx" ON "membership_record_revisions" USING btree ("membership_record_id","created_at");--> statement-breakpoint
CREATE INDEX "membership_records_election_name_idx" ON "membership_records" USING btree ("election_id","full_name");--> statement-breakpoint
ALTER TABLE "nominations" ADD CONSTRAINT "nominations_membership_record_id_membership_records_id_fk" FOREIGN KEY ("membership_record_id") REFERENCES "public"."membership_records"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "nominators" ADD CONSTRAINT "nominators_membership_record_id_membership_records_id_fk" FOREIGN KEY ("membership_record_id") REFERENCES "public"."membership_records"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "nominees" ADD CONSTRAINT "nominees_membership_record_id_membership_records_id_fk" FOREIGN KEY ("membership_record_id") REFERENCES "public"."membership_records"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "options" ADD CONSTRAINT "options_membership_record_id_membership_records_id_fk" FOREIGN KEY ("membership_record_id") REFERENCES "public"."membership_records"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "voters" ADD CONSTRAINT "voters_membership_record_id_membership_records_id_fk" FOREIGN KEY ("membership_record_id") REFERENCES "public"."membership_records"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "nominators_nominee_member_uq" ON "nominators" USING btree ("nominee_id","membership_record_id") WHERE "nominators"."membership_record_id" is not null;