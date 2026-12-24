ALTER TABLE "crm_leads" ADD COLUMN "whatsapp_ad_source_id" varchar(255);--> statement-breakpoint
ALTER TABLE "whatsapp_inbound_messages" ADD COLUMN "attempt_count" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "whatsapp_inbound_messages" ADD COLUMN "next_attempt_at" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "whatsapp_inbound_messages" ADD COLUMN "review_reason" varchar(100);--> statement-breakpoint
CREATE INDEX "whatsapp_inbound_processing_due_idx" ON "whatsapp_inbound_messages" USING btree ("processing_status","next_attempt_at","received_at");