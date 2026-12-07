ALTER TABLE "nominations" ALTER COLUMN "email" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "elections" ADD COLUMN "nominee_contact_requirement" text DEFAULT 'email' NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "nominations_election_phone_no_email_uq" ON "nominations" USING btree ("election_id","phone") WHERE "nominations"."email" is null and "nominations"."phone" is not null;