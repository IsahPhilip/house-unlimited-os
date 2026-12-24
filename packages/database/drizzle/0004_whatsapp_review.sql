ALTER TYPE "public"."whatsapp_processing_status" ADD VALUE 'dismissed';--> statement-breakpoint
ALTER TABLE "whatsapp_inbound_messages" ADD COLUMN "reviewed_by" text;--> statement-breakpoint
ALTER TABLE "whatsapp_inbound_messages" ADD COLUMN "reviewed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "whatsapp_inbound_messages" ADD CONSTRAINT "whatsapp_inbound_messages_reviewed_by_user_id_fk" FOREIGN KEY ("reviewed_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;