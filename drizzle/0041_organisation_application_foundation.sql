CREATE TABLE "organisation_applications" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "reference" text NOT NULL,
  "organisation_name" text NOT NULL,
  "organisation_type" text NOT NULL,
  "country" text NOT NULL,
  "state" text NOT NULL,
  "address" text NOT NULL,
  "official_email" text NOT NULL,
  "official_phone" text NOT NULL,
  "website" text,
  "applicant_name" text NOT NULL,
  "applicant_title" text NOT NULL,
  "applicant_email" text NOT NULL,
  "applicant_phone" text NOT NULL,
  "designated_admin_name" text NOT NULL,
  "designated_admin_email" text NOT NULL,
  "intended_use" text NOT NULL,
  "authority_confirmed" boolean NOT NULL,
  "status" text DEFAULT 'pending_review' NOT NULL,
  "email_verified_at" timestamp with time zone,
  "verification_token_hash" text,
  "verification_expires_at" timestamp with time zone,
  "applicant_access_token_hash" text,
  "applicant_access_expires_at" timestamp with time zone,
  "applicant_access_revoked_at" timestamp with time zone,
  "potential_duplicate" boolean DEFAULT false NOT NULL,
  "duplicate_match_summary" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "reviewed_at" timestamp with time zone,
  "reviewed_by_admin_id" uuid,
  "decision_reason" text,
  "provisioned_organisation_id" uuid,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "organisation_applications_reference_unique" UNIQUE("reference"),
  CONSTRAINT "organisation_applications_verification_token_hash_unique" UNIQUE("verification_token_hash"),
  CONSTRAINT "organisation_applications_applicant_access_token_hash_unique" UNIQUE("applicant_access_token_hash"),
  CONSTRAINT "organisation_applications_status_check" CHECK ("status" IN ('pending_review','clarification_requested','approved','rejected')),
  CONSTRAINT "organisation_applications_authority_check" CHECK ("authority_confirmed" = true),
  CONSTRAINT "organisation_applications_reviewed_by_admin_id_admins_id_fk" FOREIGN KEY ("reviewed_by_admin_id") REFERENCES "admins"("id") ON DELETE RESTRICT,
  CONSTRAINT "organisation_applications_provisioned_organisation_id_organisations_id_fk" FOREIGN KEY ("provisioned_organisation_id") REFERENCES "organisations"("id") ON DELETE RESTRICT
);
--> statement-breakpoint
CREATE INDEX "organisation_applications_status_created_idx" ON "organisation_applications" ("status","created_at");
--> statement-breakpoint
CREATE INDEX "organisation_applications_official_email_idx" ON "organisation_applications" ("official_email");
--> statement-breakpoint
CREATE INDEX "organisation_applications_applicant_email_idx" ON "organisation_applications" ("applicant_email");
--> statement-breakpoint
CREATE INDEX "organisation_applications_org_name_idx" ON "organisation_applications" ("organisation_name");
--> statement-breakpoint
CREATE TABLE "organisation_application_events" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "application_id" uuid NOT NULL,
  "event_type" text NOT NULL,
  "actor_type" text NOT NULL,
  "actor_email" text,
  "details" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "organisation_application_events_actor_type_check" CHECK ("actor_type" IN ('applicant','system','administrator')),
  CONSTRAINT "organisation_application_events_application_id_organisation_applications_id_fk" FOREIGN KEY ("application_id") REFERENCES "organisation_applications"("id") ON DELETE RESTRICT
);
--> statement-breakpoint
CREATE INDEX "organisation_application_events_application_created_idx" ON "organisation_application_events" ("application_id","created_at");
--> statement-breakpoint
CREATE FUNCTION reject_organisation_application_event_mutation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'organisation application events are append-only';
END;
$$;
--> statement-breakpoint
CREATE TRIGGER organisation_application_events_append_only
  BEFORE UPDATE OR DELETE ON organisation_application_events
  FOR EACH ROW EXECUTE FUNCTION reject_organisation_application_event_mutation();
