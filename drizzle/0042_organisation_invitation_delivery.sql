CREATE TABLE "organisation_application_invitation_deliveries" (
  "application_id" uuid PRIMARY KEY NOT NULL,
  "status" text NOT NULL,
  "attempt_id" uuid NOT NULL,
  "recipient_email" text NOT NULL,
  "provider" text,
  "provider_message_id" text,
  "last_error" text,
  "started_at" timestamp with time zone DEFAULT now() NOT NULL,
  "sent_at" timestamp with time zone,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "organisation_application_invitation_deliveries_attempt_id_uq" UNIQUE ("attempt_id"),
  CONSTRAINT "organisation_application_invitation_deliveries_status_check" CHECK ("status" IN ('sending','sent','failed','unknown')),
  CONSTRAINT "organisation_application_invitation_deliveries_application_id_organisation_applications_id_fk"
    FOREIGN KEY ("application_id") REFERENCES "organisation_applications"("id") ON DELETE RESTRICT
);
