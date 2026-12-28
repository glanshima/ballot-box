-- Preserve actor identity in immutable manual-payment review history.
-- Administrators are deactivated, not physically deleted, when referenced by review events.
ALTER TABLE billing_manual_payment_review_events
  DROP CONSTRAINT billing_manual_payment_review_events_actor_admin_id_admins_id_fk;
--> statement-breakpoint
ALTER TABLE billing_manual_payment_review_events
  ADD CONSTRAINT billing_manual_payment_review_events_actor_admin_id_admins_id_fk
  FOREIGN KEY (actor_admin_id) REFERENCES admins(id) ON DELETE RESTRICT;
