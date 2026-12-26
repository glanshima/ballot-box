ALTER TABLE "billing_receipts" ADD COLUMN "extracted_reference" text;
--> statement-breakpoint
ALTER TABLE "billing_receipts" ADD COLUMN "extracted_amount" text;
--> statement-breakpoint
ALTER TABLE "billing_receipts" ADD COLUMN "extracted_amount_label" text;
--> statement-breakpoint
ALTER TABLE "billing_receipts" ADD COLUMN "extracted_amount_raw" text;
--> statement-breakpoint
ALTER TABLE "billing_receipts" ADD COLUMN "extracted_amount_evidence" text;
--> statement-breakpoint
ALTER TABLE "billing_receipts" ADD COLUMN "ocr_text" text;
--> statement-breakpoint
ALTER TABLE "billing_receipts" ADD COLUMN "extraction_status" text DEFAULT 'pending' NOT NULL;
--> statement-breakpoint
ALTER TABLE "billing_receipts" ADD COLUMN "reference_source" text;
--> statement-breakpoint
ALTER TABLE "billing_receipts" ADD COLUMN "amount_source" text;
