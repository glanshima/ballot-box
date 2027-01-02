ALTER TABLE "organisation_applications"
  ADD COLUMN "pending_official_email" text,
  ADD COLUMN "email_correction_token_hash" text,
  ADD COLUMN "email_correction_expires_at" timestamp with time zone;

ALTER TABLE "organisation_applications"
  ADD CONSTRAINT "organisation_applications_email_correction_token_hash_unique" UNIQUE ("email_correction_token_hash");

ALTER TABLE "organisation_applications"
  ADD CONSTRAINT "organisation_applications_email_correction_state_check"
  CHECK (
    ("pending_official_email" IS NULL AND "email_correction_token_hash" IS NULL AND "email_correction_expires_at" IS NULL)
    OR
    ("pending_official_email" IS NOT NULL AND "email_correction_token_hash" IS NOT NULL AND "email_correction_expires_at" IS NOT NULL)
  );
