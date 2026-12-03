ALTER TABLE "nominators" ALTER COLUMN "nominator_email" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "nominations" ADD COLUMN "eligibility_accepted" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "option_suggestions" ADD COLUMN "suggested_by_membership_record_id" uuid;--> statement-breakpoint
ALTER TABLE "option_suggestions" ADD CONSTRAINT "option_suggestions_suggested_by_membership_record_id_membership_records_id_fk" FOREIGN KEY ("suggested_by_membership_record_id") REFERENCES "public"."membership_records"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "voters_membership_record_uq" ON "voters" USING btree ("membership_record_id") WHERE "voters"."membership_record_id" is not null;--> statement-breakpoint
ALTER TABLE "election_membership_roles" ADD CONSTRAINT "election_membership_roles_role_check" CHECK ("election_membership_roles"."role" IN ('register_viewer','register_manager','register_exporter','eligibility_manager','correction_officer'));--> statement-breakpoint
ALTER TABLE "elections" ADD CONSTRAINT "elections_member_number_length_check" CHECK ("elections"."membership_number_max_length" BETWEEN 1 AND 64);--> statement-breakpoint
ALTER TABLE "elections" ADD CONSTRAINT "elections_nomination_cap_check" CHECK ("elections"."max_candidates_per_nominator" IS NULL OR "elections"."max_candidates_per_nominator" BETWEEN 1 AND 100);--> statement-breakpoint
ALTER TABLE "membership_otps" ADD CONSTRAINT "membership_otps_participant_check" CHECK ("membership_otps"."participant" IN ('voter','nominator','contestant'));--> statement-breakpoint
ALTER TABLE "membership_records" ADD CONSTRAINT "membership_records_name_check" CHECK (length(trim("membership_records"."full_name")) > 0);--> statement-breakpoint
ALTER TABLE "nominators" ADD CONSTRAINT "nominators_identity_required" CHECK ("nominators"."voter_id" IS NOT NULL OR "nominators"."membership_record_id" IS NOT NULL);