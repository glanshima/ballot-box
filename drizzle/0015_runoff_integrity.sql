ALTER TABLE "ballots" ADD CONSTRAINT "ballots_runoff_round_id_runoff_rounds_id_fk" FOREIGN KEY ("runoff_round_id") REFERENCES "public"."runoff_rounds"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "runoff_rounds" ADD CONSTRAINT "runoff_round_eligibility_check" CHECK ("runoff_rounds"."eligibility" IN ('original_nonvoters','all_voters'));--> statement-breakpoint
ALTER TABLE "runoff_rounds" ADD CONSTRAINT "runoff_round_status_check" CHECK ("runoff_rounds"."status" IN ('scheduled','open','closed','cancelled'));--> statement-breakpoint
ALTER TABLE "runoff_rounds" ADD CONSTRAINT "runoff_round_schedule_check" CHECK ("runoff_rounds"."closes_at" > "runoff_rounds"."opens_at");--> statement-breakpoint
ALTER TABLE "runoff_rounds" ADD CONSTRAINT "runoff_round_count_check" CHECK ("runoff_rounds"."eligible_voter_count" > 0);--> statement-breakpoint
ALTER TABLE "runoff_rounds" ADD CONSTRAINT "runoff_round_number_check" CHECK ("runoff_rounds"."round_number" > 0);--> statement-breakpoint
ALTER TABLE "tie_resolutions" ADD CONSTRAINT "tie_resolutions_status_check" CHECK ("tie_resolutions"."status" IN ('pending','runoff','resolved','vacant','unresolved'));--> statement-breakpoint
ALTER TABLE "tie_resolutions" ADD CONSTRAINT "tie_resolutions_method_check" CHECK ("tie_resolutions"."resolution_method" IS NULL OR "tie_resolutions"."resolution_method" IN ('runoff','constitution','manual','vacant'));--> statement-breakpoint
ALTER TABLE "tie_resolutions" ADD CONSTRAINT "tie_resolutions_seats_check" CHECK ("tie_resolutions"."seats" BETWEEN 1 AND 100);