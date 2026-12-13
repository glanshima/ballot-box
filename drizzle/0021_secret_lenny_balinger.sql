ALTER TABLE "elections" ADD CONSTRAINT "elections_shared_membership_mode_check" CHECK ("elections"."shared_membership_verification_mode" IN ('strict','relaxed'));
