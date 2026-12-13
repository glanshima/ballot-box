CREATE TABLE "membership_relationship_evidence" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"election_id" uuid NOT NULL,
	"spouse_record_id" uuid NOT NULL,
	"encrypted_content" text NOT NULL,
	"content_type" text NOT NULL,
	"uploaded_by" uuid,
	"review_status" text DEFAULT 'pending' NOT NULL,
	"reviewed_by" uuid,
	"review_note" text,
	"reviewed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "membership_relationship_evidence_type_check" CHECK ("membership_relationship_evidence"."content_type" IN ('image/jpeg','image/png','image/webp','application/pdf'))
);
--> statement-breakpoint
ALTER TABLE "membership_records" DROP CONSTRAINT "membership_records_election_number_uq";--> statement-breakpoint
ALTER TABLE "elections" ADD COLUMN "shared_membership_ids_enabled" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "elections" ADD COLUMN "shared_membership_verification_mode" text DEFAULT 'strict' NOT NULL;--> statement-breakpoint
ALTER TABLE "membership_records" ADD COLUMN "member_role" text DEFAULT 'member' NOT NULL;--> statement-breakpoint
ALTER TABLE "membership_records" ADD COLUMN "spouse_of_id" uuid;--> statement-breakpoint
ALTER TABLE "membership_records" ADD COLUMN "relationship_status" text DEFAULT 'none' NOT NULL;--> statement-breakpoint
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM "membership_records" GROUP BY "election_id", lower("email") HAVING lower("email") IS NOT NULL AND count(*) > 1) THEN
    RAISE EXCEPTION 'Membership migration stopped: duplicate email addresses exist in an election register. Review and correct them before retrying.';
  END IF;
  IF EXISTS (SELECT 1 FROM "membership_records" GROUP BY "election_id", "phone" HAVING "phone" IS NOT NULL AND count(*) > 1) THEN
    RAISE EXCEPTION 'Membership migration stopped: duplicate phone numbers exist in an election register. Review and correct them before retrying.';
  END IF;
END $$;
--> statement-breakpoint
ALTER TABLE "membership_relationship_evidence" ADD CONSTRAINT "membership_relationship_evidence_election_id_elections_id_fk" FOREIGN KEY ("election_id") REFERENCES "public"."elections"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "membership_relationship_evidence" ADD CONSTRAINT "membership_relationship_evidence_spouse_record_id_membership_records_id_fk" FOREIGN KEY ("spouse_record_id") REFERENCES "public"."membership_records"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "membership_relationship_evidence" ADD CONSTRAINT "membership_relationship_evidence_uploaded_by_admins_id_fk" FOREIGN KEY ("uploaded_by") REFERENCES "public"."admins"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "membership_relationship_evidence" ADD CONSTRAINT "membership_relationship_evidence_reviewed_by_admins_id_fk" FOREIGN KEY ("reviewed_by") REFERENCES "public"."admins"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "membership_relationship_evidence_scope_idx" ON "membership_relationship_evidence" USING btree ("election_id","spouse_record_id","created_at");--> statement-breakpoint
ALTER TABLE "membership_records" ADD CONSTRAINT "membership_records_spouse_of_id_membership_records_id_fk" FOREIGN KEY ("spouse_of_id") REFERENCES "public"."membership_records"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "membership_records_election_number_role_uq" ON "membership_records" USING btree ("election_id","membership_number_hash","member_role");--> statement-breakpoint
CREATE UNIQUE INDEX "membership_records_spouse_parent_uq" ON "membership_records" USING btree ("spouse_of_id") WHERE "membership_records"."spouse_of_id" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "membership_records_election_email_uq" ON "membership_records" USING btree ("election_id",lower("email")) WHERE "membership_records"."email" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "membership_records_election_phone_uq" ON "membership_records" USING btree ("election_id","phone") WHERE "membership_records"."phone" is not null;--> statement-breakpoint
ALTER TABLE "membership_records" ADD CONSTRAINT "membership_records_relationship_check" CHECK (("membership_records"."member_role" = 'member' AND "membership_records"."spouse_of_id" IS NULL AND "membership_records"."relationship_status" = 'none') OR ("membership_records"."member_role" = 'spouse' AND "membership_records"."spouse_of_id" IS NOT NULL AND "membership_records"."relationship_status" IN ('pending','approved','rejected')));
--> statement-breakpoint
--> statement-breakpoint
CREATE FUNCTION enforce_membership_spouse_pair() RETURNS trigger AS $$
BEGIN
  IF NEW.member_role = 'spouse' THEN
    IF NOT EXISTS (
      SELECT 1 FROM membership_records p
      JOIN elections e ON e.id = NEW.election_id
      WHERE p.id = NEW.spouse_of_id AND p.election_id = NEW.election_id
        AND p.membership_number_hash = NEW.membership_number_hash AND p.member_role = 'member'
        AND e.shared_membership_ids_enabled = true
    ) THEN
      RAISE EXCEPTION 'Spouse must reference the primary Member with the same election and membership ID, with the feature enabled.';
    END IF;
    IF EXISTS (SELECT 1 FROM elections e WHERE e.id = NEW.election_id AND e.shared_membership_verification_mode = 'strict')
      AND NEW.relationship_status = 'approved'
      AND NOT EXISTS (SELECT 1 FROM membership_relationship_evidence ev WHERE ev.spouse_record_id = NEW.id AND ev.election_id = NEW.election_id AND ev.review_status = 'approved') THEN
      RAISE EXCEPTION 'Strict-mode Spouse records require approved evidence before becoming eligible.';
    END IF;
    IF EXISTS (SELECT 1 FROM elections e WHERE e.id = NEW.election_id AND e.shared_membership_verification_mode = 'relaxed')
      AND NEW.relationship_status <> 'approved' THEN
      RAISE EXCEPTION 'Relaxed-mode Spouse relationships must be recorded as declared and approved.';
    END IF;
  END IF;
  IF NEW.member_role = 'member' AND EXISTS (
    SELECT 1 FROM membership_records s
    WHERE s.spouse_of_id = NEW.id AND (s.election_id <> NEW.election_id OR s.membership_number_hash <> NEW.membership_number_hash)
  ) THEN
    RAISE EXCEPTION 'A Member cannot change election or membership ID while a Spouse record references it.';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER membership_spouse_pair_integrity
AFTER INSERT OR UPDATE ON membership_records
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION enforce_membership_spouse_pair();
