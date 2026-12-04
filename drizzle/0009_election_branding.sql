ALTER TABLE "elections" ADD COLUMN "branding_mode" text DEFAULT 'none' NOT NULL;--> statement-breakpoint
ALTER TABLE "elections" ADD COLUMN "branding_logo_layout" text DEFAULT 'left' NOT NULL;--> statement-breakpoint
ALTER TABLE "elections" ADD COLUMN "branding_banner_url" text;--> statement-breakpoint
ALTER TABLE "elections" ADD COLUMN "branding_banner_path" text;--> statement-breakpoint
ALTER TABLE "elections" ADD COLUMN "branding_left_logo_url" text;--> statement-breakpoint
ALTER TABLE "elections" ADD COLUMN "branding_left_logo_path" text;--> statement-breakpoint
ALTER TABLE "elections" ADD COLUMN "branding_right_logo_url" text;--> statement-breakpoint
ALTER TABLE "elections" ADD COLUMN "branding_right_logo_path" text;