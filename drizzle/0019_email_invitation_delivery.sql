ALTER TABLE "voters" ADD COLUMN "email_invitation_delivered" boolean DEFAULT false NOT NULL;
--> statement-breakpoint
UPDATE "voters" v
SET "email_invitation_delivered" = true
WHERE EXISTS (
	SELECT 1 FROM "message_outbox" m
	WHERE m."voter_id" = v."id"
		AND m."election_id" = v."election_id"
		AND m."type" IN ('invitation', 'reminder')
		AND m."channel" = 'email'
		AND m."status" = 'sent'
);
