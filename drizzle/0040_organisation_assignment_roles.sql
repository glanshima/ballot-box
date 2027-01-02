ALTER TABLE "admin_organisation_assignments"
  ADD COLUMN IF NOT EXISTS "role" text;
--> statement-breakpoint

UPDATE "admin_organisation_assignments" AS assignment
SET "role" = admin."role"
FROM "admins" AS admin
WHERE assignment."admin_id" = admin."id"
  AND assignment."role" IS NULL
  AND admin."role" IN ('system_admin', 'election_manager', 'assistant_election_manager');
--> statement-breakpoint

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM "admin_organisation_assignments"
    WHERE "role" IS NULL
       OR "role" NOT IN ('system_admin', 'election_manager', 'assistant_election_manager')
  ) THEN
    RAISE EXCEPTION 'Cannot enforce organisation assignment roles: one or more rows need an explicit role backfill';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'admin_org_assignment_role_check'
      AND conrelid = 'admin_organisation_assignments'::regclass
  ) THEN
    ALTER TABLE "admin_organisation_assignments"
      ADD CONSTRAINT "admin_org_assignment_role_check"
      CHECK ("role" IN ('system_admin', 'election_manager', 'assistant_election_manager'));
  END IF;
END $$;
--> statement-breakpoint

ALTER TABLE "admin_organisation_assignments"
  ALTER COLUMN "role" SET NOT NULL;
