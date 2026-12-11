CREATE TABLE "admin_organisation_assignments" (
	"admin_id" uuid NOT NULL,
	"organisation_id" uuid NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"assigned_by" uuid,
	"effective_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "admin_organisation_assignments_admin_id_organisation_id_pk" PRIMARY KEY("admin_id","organisation_id")
);
--> statement-breakpoint
CREATE TABLE "election_permission_grants" (
	"election_id" uuid NOT NULL,
	"admin_id" uuid NOT NULL,
	"permission" text NOT NULL,
	"granted_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "election_permission_grants_election_id_admin_id_permission_pk" PRIMARY KEY("election_id","admin_id","permission")
);
--> statement-breakpoint
CREATE TABLE "election_personnel_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"election_id" uuid,
	"organisation_id" uuid,
	"subject_admin_id" uuid,
	"subject_email" text NOT NULL,
	"subject_name" text,
	"assigned_role" text,
	"actor_admin_id" uuid,
	"actor_email" text NOT NULL,
	"event_type" text NOT NULL,
	"details" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "organisations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"slug" text NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"contact_email" text,
	"contact_phone" text,
	"address" text,
	"logo_url" text,
	"settings" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "organisations_slug_unique" UNIQUE("slug")
);
--> statement-breakpoint
CREATE TABLE "platform_settings" (
	"key" text PRIMARY KEY NOT NULL,
	"value" jsonb NOT NULL,
	"updated_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "admins" ALTER COLUMN "role" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "admins" ADD COLUMN "account_status" text DEFAULT 'invitation_pending' NOT NULL;--> statement-breakpoint
ALTER TABLE "audit_log" ADD COLUMN "actor_id" uuid;--> statement-breakpoint
ALTER TABLE "audit_log" ADD COLUMN "organisation_id" uuid;--> statement-breakpoint
ALTER TABLE "audit_log" ADD COLUMN "target_type" text;--> statement-breakpoint
ALTER TABLE "audit_log" ADD COLUMN "target_id" text;--> statement-breakpoint
ALTER TABLE "election_admins" ADD COLUMN "assigned_role" text;--> statement-breakpoint
ALTER TABLE "election_admins" ADD COLUMN "status" text DEFAULT 'active' NOT NULL;--> statement-breakpoint
ALTER TABLE "election_admins" ADD COLUMN "assigned_by" uuid;--> statement-breakpoint
ALTER TABLE "election_admins" ADD COLUMN "effective_at" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "election_admins" ADD COLUMN "expires_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "elections" ADD COLUMN "organisation_id" uuid;--> statement-breakpoint
ALTER TABLE "admin_organisation_assignments" ADD CONSTRAINT "admin_organisation_assignments_admin_id_admins_id_fk" FOREIGN KEY ("admin_id") REFERENCES "public"."admins"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "admin_organisation_assignments" ADD CONSTRAINT "admin_organisation_assignments_organisation_id_organisations_id_fk" FOREIGN KEY ("organisation_id") REFERENCES "public"."organisations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "admin_organisation_assignments" ADD CONSTRAINT "admin_organisation_assignments_assigned_by_admins_id_fk" FOREIGN KEY ("assigned_by") REFERENCES "public"."admins"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "election_permission_grants" ADD CONSTRAINT "election_permission_grants_election_id_elections_id_fk" FOREIGN KEY ("election_id") REFERENCES "public"."elections"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "election_permission_grants" ADD CONSTRAINT "election_permission_grants_admin_id_admins_id_fk" FOREIGN KEY ("admin_id") REFERENCES "public"."admins"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "election_permission_grants" ADD CONSTRAINT "election_permission_grants_granted_by_admins_id_fk" FOREIGN KEY ("granted_by") REFERENCES "public"."admins"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "election_personnel_events" ADD CONSTRAINT "election_personnel_events_election_id_elections_id_fk" FOREIGN KEY ("election_id") REFERENCES "public"."elections"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "election_personnel_events" ADD CONSTRAINT "election_personnel_events_organisation_id_organisations_id_fk" FOREIGN KEY ("organisation_id") REFERENCES "public"."organisations"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "election_personnel_events" ADD CONSTRAINT "election_personnel_events_subject_admin_id_admins_id_fk" FOREIGN KEY ("subject_admin_id") REFERENCES "public"."admins"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "election_personnel_events" ADD CONSTRAINT "election_personnel_events_actor_admin_id_admins_id_fk" FOREIGN KEY ("actor_admin_id") REFERENCES "public"."admins"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "organisations" ADD CONSTRAINT "organisations_created_by_admins_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."admins"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "platform_settings" ADD CONSTRAINT "platform_settings_updated_by_admins_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."admins"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "admin_organisation_assignments_org_idx" ON "admin_organisation_assignments" USING btree ("organisation_id","status");--> statement-breakpoint
CREATE INDEX "election_permission_grants_admin_idx" ON "election_permission_grants" USING btree ("admin_id","election_id");--> statement-breakpoint
CREATE INDEX "election_personnel_events_election_idx" ON "election_personnel_events" USING btree ("election_id","created_at");--> statement-breakpoint
CREATE INDEX "election_personnel_events_subject_idx" ON "election_personnel_events" USING btree ("subject_admin_id","created_at");--> statement-breakpoint
ALTER TABLE "audit_log" ADD CONSTRAINT "audit_log_actor_id_admins_id_fk" FOREIGN KEY ("actor_id") REFERENCES "public"."admins"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "audit_log" ADD CONSTRAINT "audit_log_organisation_id_organisations_id_fk" FOREIGN KEY ("organisation_id") REFERENCES "public"."organisations"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "election_admins" ADD CONSTRAINT "election_admins_assigned_by_admins_id_fk" FOREIGN KEY ("assigned_by") REFERENCES "public"."admins"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
UPDATE "election_admins" ea SET "granted_by" = NULL
WHERE ea."granted_by" IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM "admins" a WHERE a."id" = ea."granted_by");--> statement-breakpoint
ALTER TABLE "election_admins" ADD CONSTRAINT "election_admins_granted_by_admins_id_fk" FOREIGN KEY ("granted_by") REFERENCES "public"."admins"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "elections" ADD CONSTRAINT "elections_organisation_id_organisations_id_fk" FOREIGN KEY ("organisation_id") REFERENCES "public"."organisations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
-- Existing Super Admins remain active. Existing generic admins are intentionally
-- retired by hard deletion after immutable snapshots preserve their assignment history.
UPDATE admins SET account_status = 'active' WHERE role = 'super_admin';--> statement-breakpoint

-- Preserve who was assigned what before deleting legacy admin identities. The
-- schema never recorded a dependable actor for broad election_admins rows.
INSERT INTO election_personnel_events
  (election_id, organisation_id, subject_admin_id, subject_email, subject_name,
   assigned_role, actor_admin_id, actor_email, event_type, details, created_at)
SELECT ea.election_id, e.organisation_id, a.id, a.email, a.name,
       NULL, NULL, 'Unknown (legacy assignment actor not recorded)',
       'legacy_assignment_retired',
       jsonb_build_object('legacy_assignment', true,
                          'can_distribute_access_codes', ea.can_distribute_access_codes,
                          'assignment_created_at', ea.created_at),
       now()
FROM election_admins ea
JOIN admins a ON a.id = ea.admin_id AND a.role = 'admin'
JOIN elections e ON e.id = ea.election_id;--> statement-breakpoint

INSERT INTO election_personnel_events
  (election_id, organisation_id, subject_admin_id, subject_email, subject_name,
   assigned_role, actor_admin_id, actor_email, event_type, details, created_at)
SELECT mr.election_id, e.organisation_id, subject.id, subject.email, subject.name,
       NULL, actor.id, COALESCE(actor.email, 'Unknown (legacy actor)'),
       'legacy_membership_role_retired',
       jsonb_build_object('legacy_assignment', true, 'membership_role', mr.role,
                          'assignment_created_at', mr.created_at),
       now()
FROM election_membership_roles mr
JOIN admins subject ON subject.id = mr.admin_id AND subject.role = 'admin'
JOIN elections e ON e.id = mr.election_id
LEFT JOIN admins actor ON actor.id = mr.assigned_by;--> statement-breakpoint

-- Keep audit actor text intact; add the relational id only for surviving accounts.
UPDATE audit_log al SET actor_id = a.id
FROM admins a
WHERE al.actor_id IS NULL AND lower(al.actor) = lower(a.email) AND a.role <> 'admin';--> statement-breakpoint

-- This column historically represented the access-code grantor. Avoid a broken
-- FK when its account is removed; the event snapshot above preserves assignment facts.
UPDATE election_admins SET granted_by = NULL
WHERE granted_by IN (SELECT id FROM admins WHERE role = 'admin');--> statement-breakpoint

DELETE FROM admins WHERE role = 'admin';--> statement-breakpoint

CREATE OR REPLACE FUNCTION prevent_immutable_history_mutation() RETURNS trigger AS $$
BEGIN
  -- Foreign-key cleanup may clear an actor/subject reference when its account
  -- or scope is deleted. The email/name snapshots and event payload stay fixed.
  IF TG_OP = 'UPDATE' AND TG_TABLE_NAME = 'audit_log'
    AND (NEW.actor_id IS NULL OR NEW.actor_id IS NOT DISTINCT FROM OLD.actor_id)
    AND (NEW.organisation_id IS NULL OR NEW.organisation_id IS NOT DISTINCT FROM OLD.organisation_id)
    AND (to_jsonb(NEW) - ARRAY['actor_id', 'organisation_id']) = (to_jsonb(OLD) - ARRAY['actor_id', 'organisation_id']) THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'UPDATE' AND TG_TABLE_NAME = 'election_personnel_events'
    AND (NEW.election_id IS NULL OR NEW.election_id IS NOT DISTINCT FROM OLD.election_id)
    AND (NEW.organisation_id IS NULL OR NEW.organisation_id IS NOT DISTINCT FROM OLD.organisation_id)
    AND (NEW.subject_admin_id IS NULL OR NEW.subject_admin_id IS NOT DISTINCT FROM OLD.subject_admin_id)
    AND (NEW.actor_admin_id IS NULL OR NEW.actor_admin_id IS NOT DISTINCT FROM OLD.actor_admin_id)
    AND (to_jsonb(NEW) - ARRAY['election_id', 'organisation_id', 'subject_admin_id', 'actor_admin_id']) =
        (to_jsonb(OLD) - ARRAY['election_id', 'organisation_id', 'subject_admin_id', 'actor_admin_id']) THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION '% is immutable; append a new history event instead', TG_TABLE_NAME;
END;
$$ LANGUAGE plpgsql;--> statement-breakpoint

CREATE TRIGGER audit_log_immutable
  BEFORE UPDATE OR DELETE ON audit_log
  FOR EACH ROW EXECUTE FUNCTION prevent_immutable_history_mutation();--> statement-breakpoint
CREATE TRIGGER election_personnel_events_immutable
  BEFORE UPDATE OR DELETE ON election_personnel_events
  FOR EACH ROW EXECUTE FUNCTION prevent_immutable_history_mutation();
