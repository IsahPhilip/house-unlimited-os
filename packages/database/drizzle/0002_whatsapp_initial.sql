CREATE TYPE "public"."whatsapp_processing_status" AS ENUM('pending', 'processed', 'needs_review');--> statement-breakpoint
CREATE TABLE "whatsapp_inbound_messages" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"provider_message_id" varchar(512) NOT NULL,
	"waba_id" varchar(100) NOT NULL,
	"phone_number_id" varchar(100) NOT NULL,
	"sender_id" varchar(255) NOT NULL,
	"sender_name" varchar(200),
	"message_type" varchar(50) NOT NULL,
	"text_content" text,
	"media_id" varchar(255),
	"referral" jsonb,
	"provider_timestamp" timestamp with time zone NOT NULL,
	"received_at" timestamp with time zone DEFAULT now() NOT NULL,
	"lead_id" uuid,
	"processing_status" "whatsapp_processing_status" DEFAULT 'pending' NOT NULL,
	"processed_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "whatsapp_inbound_messages" ADD CONSTRAINT "whatsapp_inbound_messages_lead_id_crm_leads_id_fk" FOREIGN KEY ("lead_id") REFERENCES "public"."crm_leads"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "whatsapp_provider_message_unique" ON "whatsapp_inbound_messages" USING btree ("phone_number_id","provider_message_id");--> statement-breakpoint
CREATE INDEX "whatsapp_processing_queue_idx" ON "whatsapp_inbound_messages" USING btree ("processing_status","received_at");--> statement-breakpoint
CREATE INDEX "whatsapp_sender_idx" ON "whatsapp_inbound_messages" USING btree ("phone_number_id","sender_id","provider_timestamp");--> statement-breakpoint
CREATE INDEX "whatsapp_lead_idx" ON "whatsapp_inbound_messages" USING btree ("lead_id");