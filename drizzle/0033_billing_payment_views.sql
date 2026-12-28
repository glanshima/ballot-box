CREATE TABLE "billing_manual_payment_views" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "payment_id" uuid NOT NULL REFERENCES "payment_transactions"("id") ON DELETE RESTRICT,
  "admin_id" uuid NOT NULL REFERENCES "admins"("id") ON DELETE RESTRICT,
  "first_viewed_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "billing_manual_payment_views_payment_admin_uq" UNIQUE("payment_id", "admin_id")
);
--> statement-breakpoint
CREATE INDEX "billing_manual_payment_views_payment_idx"
  ON "billing_manual_payment_views" USING btree ("payment_id", "first_viewed_at");
