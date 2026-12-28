-- Preserve each uploaded receipt as an evidence revision and allow append-only Finance review rounds.
DROP INDEX IF EXISTS billing_receipts_order_uq;
--> statement-breakpoint
CREATE INDEX billing_receipts_order_created_idx ON billing_receipts(order_id, created_at);
--> statement-breakpoint
ALTER TABLE billing_manual_payment_recommendations
  ADD COLUMN review_round integer NOT NULL DEFAULT 1,
  ADD COLUMN evidence_receipt_id uuid;
--> statement-breakpoint
UPDATE billing_manual_payment_recommendations r
SET evidence_receipt_id = receipt.id
FROM payment_transactions p
JOIN LATERAL (
  SELECT br.id
  FROM billing_receipts br
  WHERE br.order_id = p.order_id
  ORDER BY br.created_at DESC, br.id DESC
  LIMIT 1
) receipt ON true
WHERE p.id = r.payment_id;
--> statement-breakpoint
ALTER TABLE billing_manual_payment_recommendations
  ALTER COLUMN evidence_receipt_id SET NOT NULL,
  ADD CONSTRAINT billing_manual_payment_recommendations_evidence_fk
    FOREIGN KEY (evidence_receipt_id) REFERENCES billing_receipts(id) ON DELETE RESTRICT;
--> statement-breakpoint
ALTER TABLE billing_manual_payment_recommendations
  DROP CONSTRAINT billing_manual_payment_recommendations_payment_uq,
  DROP CONSTRAINT billing_manual_payment_recommendations_recommendation_check,
  ADD CONSTRAINT billing_manual_payment_recommendations_payment_round_uq UNIQUE(payment_id, review_round),
  ADD CONSTRAINT billing_manual_payment_recommendations_recommendation_check
    CHECK (recommendation IN ('verified','rejected','more_information'));
--> statement-breakpoint
CREATE INDEX billing_manual_payment_recommendations_evidence_idx
  ON billing_manual_payment_recommendations(evidence_receipt_id);
--> statement-breakpoint
ALTER TABLE billing_manual_payment_final_decisions
  ADD COLUMN recommendation_id uuid,
  ADD COLUMN evidence_receipt_id uuid;
--> statement-breakpoint
UPDATE billing_manual_payment_final_decisions d
SET recommendation_id = r.id, evidence_receipt_id = r.evidence_receipt_id
FROM billing_manual_payment_recommendations r
WHERE r.payment_id = d.payment_id;
--> statement-breakpoint
ALTER TABLE billing_manual_payment_final_decisions
  ALTER COLUMN recommendation_id SET NOT NULL,
  ALTER COLUMN evidence_receipt_id SET NOT NULL,
  ADD CONSTRAINT billing_manual_payment_final_decisions_recommendation_fk
    FOREIGN KEY (recommendation_id) REFERENCES billing_manual_payment_recommendations(id) ON DELETE RESTRICT,
  ADD CONSTRAINT billing_manual_payment_final_decisions_evidence_fk
    FOREIGN KEY (evidence_receipt_id) REFERENCES billing_receipts(id) ON DELETE RESTRICT;
--> statement-breakpoint
CREATE INDEX billing_manual_payment_final_decisions_recommendation_idx
  ON billing_manual_payment_final_decisions(recommendation_id);

--> statement-breakpoint
ALTER TABLE billing_manual_payment_review_events
  DROP CONSTRAINT billing_manual_payment_review_events_type_check,
  ADD CONSTRAINT billing_manual_payment_review_events_type_check
    CHECK (event_type IN ('amount_mismatch','approval_recorded','rejected','evidence_resubmitted'));
