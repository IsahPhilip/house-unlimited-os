CREATE TYPE "public"."whatsapp_sender_identity_type" AS ENUM('phone', 'bsuid', 'unresolved');--> statement-breakpoint
CREATE TABLE "whatsapp_conversations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"waba_id" varchar(100) NOT NULL,
	"phone_number_id" varchar(100) NOT NULL,
	"sender_identity_type" "whatsapp_sender_identity_type" NOT NULL,
	"sender_identity_key" varchar(512) NOT NULL,
	"sender_name" varchar(200),
	"contact_id" uuid,
	"last_message_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "whatsapp_conversation_identity_unique" UNIQUE("waba_id","phone_number_id","sender_identity_type","sender_identity_key")
);
--> statement-breakpoint
CREATE TABLE "whatsapp_message_reads" (
	"inbound_message_id" uuid NOT NULL,
	"staff_user_id" text NOT NULL,
	"read_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "whatsapp_message_reads_inbound_message_id_staff_user_id_pk" PRIMARY KEY("inbound_message_id","staff_user_id")
);
--> statement-breakpoint
ALTER TABLE "whatsapp_inbound_messages" ADD COLUMN "conversation_id" uuid;--> statement-breakpoint
ALTER TABLE "whatsapp_inbound_messages" ADD COLUMN "sender_identity_type" "whatsapp_sender_identity_type";--> statement-breakpoint
ALTER TABLE "whatsapp_inbound_messages" ADD COLUMN "sender_identity_key" varchar(512);--> statement-breakpoint
ALTER TABLE "whatsapp_inbound_messages" ADD COLUMN "sender_bsuid" varchar(255);--> statement-breakpoint
ALTER TABLE "whatsapp_inbound_messages" ADD COLUMN "sender_parent_bsuid" varchar(255);--> statement-breakpoint
ALTER TABLE "whatsapp_inbound_messages" ADD COLUMN "sender_username" varchar(255);--> statement-breakpoint
ALTER TABLE "whatsapp_conversations" ADD CONSTRAINT "whatsapp_conversations_contact_id_crm_contacts_id_fk" FOREIGN KEY ("contact_id") REFERENCES "public"."crm_contacts"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "whatsapp_message_reads" ADD CONSTRAINT "whatsapp_message_reads_staff_user_id_user_id_fk" FOREIGN KEY ("staff_user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "whatsapp_message_reads" ADD CONSTRAINT "whatsapp_message_reads_inbound_fk" FOREIGN KEY ("inbound_message_id") REFERENCES "public"."whatsapp_inbound_messages"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "whatsapp_conversations_recent_idx" ON "whatsapp_conversations" USING btree ("waba_id","phone_number_id","last_message_at","id");--> statement-breakpoint
CREATE INDEX "whatsapp_conversations_contact_idx" ON "whatsapp_conversations" USING btree ("contact_id");--> statement-breakpoint
CREATE INDEX "whatsapp_message_reads_staff_idx" ON "whatsapp_message_reads" USING btree ("staff_user_id","inbound_message_id");--> statement-breakpoint
ALTER TABLE "whatsapp_inbound_messages" ADD CONSTRAINT "whatsapp_inbound_conversation_fk" FOREIGN KEY ("conversation_id") REFERENCES "public"."whatsapp_conversations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "whatsapp_conversation_messages_idx" ON "whatsapp_inbound_messages" USING btree ("conversation_id","provider_timestamp","received_at","id");--> statement-breakpoint
CREATE INDEX "whatsapp_inbound_recent_idx" ON "whatsapp_inbound_messages" USING btree ("waba_id","phone_number_id","provider_timestamp","id");--> statement-breakpoint
CREATE INDEX "whatsapp_lead_messages_idx" ON "whatsapp_inbound_messages" USING btree ("lead_id","provider_timestamp","id") WHERE "whatsapp_inbound_messages"."lead_id" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "whatsapp_inbound_unlinked_idx" ON "whatsapp_inbound_messages" USING btree ("received_at","id") WHERE "whatsapp_inbound_messages"."conversation_id" IS NULL;