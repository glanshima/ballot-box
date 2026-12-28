-- Harden staged manual-payment review history and evidence integrity.
-- This is a corrective migration: do not rewrite already-applied 0035/0036.

CREATE OR REPLACE FUNCTION prevent_billing_review_history_mutation()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'Billing review history is immutable; create a new review round or decision instead.'
    USING ERRCODE = '55000';
END;
$$;
--> statement-breakpoint
CREATE TRIGGER billing_manual_payment_recommendations_immutable
  BEFORE UPDATE OR DELETE OR TRUNCATE ON billing_manual_payment_recommendations
  FOR EACH STATEMENT
  EXECUTE FUNCTION prevent_billing_review_history_mutation();
--> statement-breakpoint
CREATE TRIGGER billing_manual_payment_final_decisions_immutable
  BEFORE UPDATE OR DELETE OR TRUNCATE ON billing_manual_payment_final_decisions
  FOR EACH STATEMENT
  EXECUTE FUNCTION prevent_billing_review_history_mutation();
--> statement-breakpoint
CREATE TRIGGER billing_manual_payment_review_events_immutable
  BEFORE UPDATE OR DELETE OR TRUNCATE ON billing_manual_payment_review_events
  FOR EACH STATEMENT
  EXECUTE FUNCTION prevent_billing_review_history_mutation();
--> statement-breakpoint

-- A recommendation must reference receipt evidence belonging to the same payment order.
CREATE OR REPLACE FUNCTION validate_billing_payment_recommendation_evidence()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  payment_order_id uuid;
  evidence_order_id uuid;
  expected_round integer;
BEGIN
  SELECT p.order_id
    INTO payment_order_id
  FROM payment_transactions p
  WHERE p.id = NEW.payment_id
  FOR UPDATE;

  IF payment_order_id IS NULL THEN
    RAISE EXCEPTION 'Payment does not exist for this recommendation.'
      USING ERRCODE = '23503';
  END IF;

  SELECT br.order_id
    INTO evidence_order_id
  FROM billing_receipts br
  WHERE br.id = NEW.evidence_receipt_id;

  IF evidence_order_id IS NULL OR evidence_order_id <> payment_order_id THEN
    RAISE EXCEPTION 'Receipt evidence must belong to the same payment order.'
      USING ERRCODE = '23514';
  END IF;

  SELECT COALESCE(MAX(r.review_round), 0) + 1
    INTO expected_round
  FROM billing_manual_payment_recommendations r
  WHERE r.payment_id = NEW.payment_id;

  IF NEW.review_round <> expected_round THEN
    RAISE EXCEPTION 'Review rounds must be submitted in sequence; expected round %.', expected_round
      USING ERRCODE = '23514';
  END IF;

  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER billing_manual_payment_recommendations_validate_evidence
  BEFORE INSERT ON billing_manual_payment_recommendations
  FOR EACH ROW
  EXECUTE FUNCTION validate_billing_payment_recommendation_evidence();
--> statement-breakpoint

-- The final decision must point to the exact recommendation and evidence reviewed.
ALTER TABLE billing_manual_payment_recommendations
  ADD CONSTRAINT billing_manual_payment_recommendations_id_payment_evidence_uq
  UNIQUE (id, payment_id, evidence_receipt_id);
--> statement-breakpoint
ALTER TABLE billing_manual_payment_final_decisions
  ADD CONSTRAINT billing_manual_payment_final_decisions_review_match_fk
  FOREIGN KEY (recommendation_id, payment_id, evidence_receipt_id)
  REFERENCES billing_manual_payment_recommendations (id, payment_id, evidence_receipt_id)
  ON DELETE RESTRICT;
--> statement-breakpoint

-- Review rounds are positive integers; the payment/round unique constraint from 0036
-- remains the concurrency-safe duplicate-round guard.
ALTER TABLE billing_manual_payment_recommendations
  ADD CONSTRAINT billing_manual_payment_recommendations_review_round_positive
  CHECK (review_round > 0);
