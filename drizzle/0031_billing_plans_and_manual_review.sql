CREATE TABLE "billing_plans" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "name" text NOT NULL,
  "description" text,
  "amount_minor" integer NOT NULL,
  "currency" text NOT NULL,
  "status" text DEFAULT 'draft' NOT NULL,
  "sort_order" integer DEFAULT 0 NOT NULL,
  "created_by_admin_id" uuid,
  "updated_by_admin_id" uuid,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "billing_plans_name_check" CHECK (length(trim("name")) BETWEEN 2 AND 100),
  CONSTRAINT "billing_plans_amount_check" CHECK ("amount_minor" > 0),
  CONSTRAINT "billing_plans_currency_check" CHECK ("currency" ~ '^[A-Z]{3}$'),
  CONSTRAINT "billing_plans_status_check" CHECK ("status" IN ('draft','active','archived'))
);
--> statement-breakpoint
ALTER TABLE "billing_plans" ADD CONSTRAINT "billing_plans_created_by_admin_id_admins_id_fk" FOREIGN KEY ("created_by_admin_id") REFERENCES "public"."admins"("id") ON DELETE set null;
--> statement-breakpoint
ALTER TABLE "billing_plans" ADD CONSTRAINT "billing_plans_updated_by_admin_id_admins_id_fk" FOREIGN KEY ("updated_by_admin_id") REFERENCES "public"."admins"("id") ON DELETE set null;
--> statement-breakpoint
CREATE INDEX "billing_plans_status_sort_idx" ON "billing_plans" USING btree ("status","sort_order","created_at");
--> statement-breakpoint
ALTER TABLE "election_orders" ADD COLUMN "plan_id" uuid;
--> statement-breakpoint
ALTER TABLE "election_orders" ADD COLUMN "plan_name_snapshot" text;
--> statement-breakpoint
ALTER TABLE "election_orders" ADD COLUMN "plan_description_snapshot" text;
--> statement-breakpoint
ALTER TABLE "election_orders" ADD CONSTRAINT "election_orders_plan_id_billing_plans_id_fk" FOREIGN KEY ("plan_id") REFERENCES "public"."billing_plans"("id") ON DELETE set null;
--> statement-breakpoint
CREATE TABLE "billing_manual_payment_approvals" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "payment_id" uuid NOT NULL,
  "reviewer_admin_id" uuid NOT NULL,
  "verified_amount_minor" integer NOT NULL,
  "note" text NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "billing_manual_payment_approvals_reviewer_uq" UNIQUE ("payment_id","reviewer_admin_id"),
  CONSTRAINT "billing_manual_payment_approvals_amount_check" CHECK ("verified_amount_minor" > 0)
);
--> statement-breakpoint
ALTER TABLE "billing_manual_payment_approvals" ADD CONSTRAINT "billing_manual_payment_approvals_payment_id_payment_transactions_id_fk" FOREIGN KEY ("payment_id") REFERENCES "public"."payment_transactions"("id") ON DELETE restrict;
--> statement-breakpoint
ALTER TABLE "billing_manual_payment_approvals" ADD CONSTRAINT "billing_manual_payment_approvals_reviewer_admin_id_admins_id_fk" FOREIGN KEY ("reviewer_admin_id") REFERENCES "public"."admins"("id") ON DELETE restrict;
--> statement-breakpoint
CREATE INDEX "billing_manual_payment_approvals_payment_idx" ON "billing_manual_payment_approvals" USING btree ("payment_id","created_at");
--> statement-breakpoint
CREATE TABLE "billing_manual_payment_review_events" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "payment_id" uuid NOT NULL,
  "actor_admin_id" uuid,
  "event_type" text NOT NULL,
  "expected_amount_minor" integer NOT NULL,
  "submitted_amount_minor" integer NOT NULL,
  "verified_amount_minor" integer,
  "note" text NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "billing_manual_payment_review_events_type_check" CHECK ("event_type" IN ('amount_mismatch','approval_recorded','rejected'))
);
--> statement-breakpoint
ALTER TABLE "billing_manual_payment_review_events" ADD CONSTRAINT "billing_manual_payment_review_events_payment_id_payment_transactions_id_fk" FOREIGN KEY ("payment_id") REFERENCES "public"."payment_transactions"("id") ON DELETE restrict;
--> statement-breakpoint
ALTER TABLE "billing_manual_payment_review_events" ADD CONSTRAINT "billing_manual_payment_review_events_actor_admin_id_admins_id_fk" FOREIGN KEY ("actor_admin_id") REFERENCES "public"."admins"("id") ON DELETE set null;
--> statement-breakpoint
CREATE INDEX "billing_manual_payment_review_events_payment_idx" ON "billing_manual_payment_review_events" USING btree ("payment_id","created_at");
--> statement-breakpoint
INSERT INTO "billing_plans" ("name","description","amount_minor","currency","status","sort_order")
SELECT 'Standard Election','One real-election entitlement', "amount_minor", "currency",'active',0
FROM "billing_settings" WHERE "id"='platform'
ON CONFLICT DO NOTHING;
