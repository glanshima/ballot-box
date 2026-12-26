-- Add append-only staged review records; legacy approval/event rows remain untouched.
CREATE TABLE billing_manual_payment_recommendations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  payment_id uuid NOT NULL REFERENCES payment_transactions(id) ON DELETE RESTRICT,
  reviewer_admin_id uuid NOT NULL REFERENCES admins(id) ON DELETE RESTRICT,
  revision integer NOT NULL,
  recommendation text NOT NULL,
  verified_amount_minor integer,
  note text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT billing_manual_payment_recommendations_recommendation_check
    CHECK (recommendation IN ('verified','rejected','more_information')),
  CONSTRAINT billing_manual_payment_recommendations_payment_revision_uq UNIQUE(payment_id, revision),
  CONSTRAINT billing_manual_payment_recommendations_revision_check CHECK (revision > 0),
  CONSTRAINT billing_manual_payment_recommendations_amount_check
    CHECK (verified_amount_minor IS NULL OR verified_amount_minor > 0)
);
--> statement-breakpoint
CREATE INDEX billing_manual_payment_recommendations_payment_idx
  ON billing_manual_payment_recommendations(payment_id, revision);
--> statement-breakpoint
CREATE INDEX billing_manual_payment_recommendations_reviewer_idx
  ON billing_manual_payment_recommendations(reviewer_admin_id, created_at);
--> statement-breakpoint
CREATE TABLE billing_manual_payment_final_decisions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  payment_id uuid NOT NULL REFERENCES payment_transactions(id) ON DELETE RESTRICT,
  administrator_id uuid NOT NULL REFERENCES admins(id) ON DELETE RESTRICT,
  decision text NOT NULL,
  verified_amount_minor integer,
  note text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT billing_manual_payment_final_decisions_decision_check
    CHECK (decision IN ('verified','rejected')),
  CONSTRAINT billing_manual_payment_final_decisions_payment_uq UNIQUE(payment_id),
  CONSTRAINT billing_manual_payment_final_decisions_amount_check
    CHECK (verified_amount_minor IS NULL OR verified_amount_minor > 0)
);
--> statement-breakpoint
CREATE INDEX billing_manual_payment_final_decisions_admin_idx
  ON billing_manual_payment_final_decisions(administrator_id, created_at);
