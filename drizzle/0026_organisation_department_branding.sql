ALTER TABLE "organisations"
  ADD COLUMN "secondary_logo_url" text,
  ADD COLUMN "branding_mode" text DEFAULT 'logos' NOT NULL,
  ADD COLUMN "branding_logo_layout" text DEFAULT 'left' NOT NULL,
  ADD COLUMN "branding_banner_url" text,
  ADD COLUMN "branding_banner_path" text,
  ADD COLUMN "logo_path" text,
  ADD COLUMN "secondary_logo_path" text,
  ADD COLUMN "branding_website" text;
--> statement-breakpoint
CREATE TABLE "departments" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "organisation_id" uuid NOT NULL REFERENCES "organisations"("id") ON DELETE CASCADE,
  "name" text NOT NULL,
  "slug" text NOT NULL,
  "primary_logo_mode" text DEFAULT 'inherit' NOT NULL,
  "primary_logo_url" text,
  "primary_logo_path" text,
  "secondary_logo_mode" text DEFAULT 'inherit' NOT NULL,
  "secondary_logo_url" text,
  "secondary_logo_path" text,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "departments_organisation_slug_uq" UNIQUE("organisation_id","slug"),
  CONSTRAINT "departments_primary_logo_mode_check" CHECK ("primary_logo_mode" IN ('inherit','custom','hidden')),
  CONSTRAINT "departments_secondary_logo_mode_check" CHECK ("secondary_logo_mode" IN ('inherit','custom','hidden')),
  CONSTRAINT "departments_primary_custom_logo_check" CHECK ("primary_logo_mode" <> 'custom' OR "primary_logo_url" IS NOT NULL),
  CONSTRAINT "departments_secondary_custom_logo_check" CHECK ("secondary_logo_mode" <> 'custom' OR "secondary_logo_url" IS NOT NULL)
);
--> statement-breakpoint
CREATE INDEX "departments_organisation_idx" ON "departments" USING btree ("organisation_id");
--> statement-breakpoint
ALTER TABLE "elections" ADD COLUMN "department_id" uuid REFERENCES "departments"("id") ON DELETE SET NULL;
