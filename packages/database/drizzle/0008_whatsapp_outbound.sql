CREATE TYPE "public"."whatsapp_automation_state" AS ENUM('paused', 'active', 'human_handover');--> statement-breakpoint
CREATE TYPE "public"."whatsapp_delivery_status" AS ENUM('sent', 'delivered', 'read', 'failed');--> statement-breakpoint
CREATE TYPE "public"."whatsapp_outbound_mode" AS ENUM('mock', 'test');--> statement-breakpoint
CREATE TYPE "public"."whatsapp_outbound_origin" AS ENUM('manual', 'automation');--> statement-breakpoint
CREATE TYPE "public"."whatsapp_outbound_status" AS ENUM('queued', 'sending', 'accepted', 'sent', 'delivered', 'read', 'failed', 'cancelled', 'unknown_delivery');--> statement-breakpoint
CREATE TYPE "public"."whatsapp_preference_action" AS ENUM('opt_in', 'opt_out');--> statement-breakpoint
CREATE TYPE "public"."whatsapp_preference_source" AS ENUM('staff', 'inbound');--> statement-breakpoint
CREATE TABLE "whatsapp_delivery_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"outbound_message_id" uuid,
	"callback_id" uuid,
	"provider_message_id" varchar(512) NOT NULL,
	"waba_id" varchar(100) NOT NULL,
	"phone_number_id" varchar(100) NOT NULL,
	"status" "whatsapp_delivery_status" NOT NULL,
	"provider_timestamp" timestamp with time zone NOT NULL,
	"error_code" varchar(64),
	"error_description" varchar(200),
	"received_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "whatsapp_delivery_event_unique" UNIQUE("waba_id","phone_number_id","provider_message_id","status","provider_timestamp")
);
--> statement-breakpoint
CREATE TABLE "whatsapp_outbound_messages" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"conversation_id" uuid NOT NULL,
	"lead_id" uuid NOT NULL,
	"contact_id" uuid,
	"waba_id" varchar(100) NOT NULL,
	"phone_number_id" varchar(100) NOT NULL,
	"recipient_identity" varchar(512) NOT NULL,
	"recipient_identity_type" "whatsapp_sender_identity_type" NOT NULL,
	"message_type" varchar(50) DEFAULT 'text' NOT NULL,
	"content" text NOT NULL,
	"origin" "whatsapp_outbound_origin" NOT NULL,
	"mode" "whatsapp_outbound_mode" NOT NULL,
	"sent_by" text,
	"idempotency_key" uuid NOT NULL,
	"provider_message_id" varchar(512),
	"status" "whatsapp_outbound_status" DEFAULT 'queued' NOT NULL,
	"attempt_count" integer DEFAULT 0 NOT NULL,
	"next_attempt_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_attempt_at" timestamp with time zone,
	"claim_token" uuid,
	"lease_until" timestamp with time zone,
	"accepted_at" timestamp with time zone,
	"sent_at" timestamp with time zone,
	"delivered_at" timestamp with time zone,
	"read_at" timestamp with time zone,
	"failed_at" timestamp with time zone,
	"error_code" varchar(64),
	"error_description" varchar(200),
	"inbox_changed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "whatsapp_outbound_idempotency_unique" UNIQUE("idempotency_key"),
	CONSTRAINT "whatsapp_outbound_text_check" CHECK ("whatsapp_outbound_messages"."message_type" = 'text' AND length("whatsapp_outbound_messages"."content") BETWEEN 1 AND 4096)
);
--> statement-breakpoint
CREATE TABLE "whatsapp_preference_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"conversation_id" uuid NOT NULL,
	"contact_id" uuid,
	"inbound_message_id" uuid,
	"staff_user_id" text,
	"action" "whatsapp_preference_action" NOT NULL,
	"source" "whatsapp_preference_source" NOT NULL,
	"purpose" varchar(64) NOT NULL,
	"occurred_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "whatsapp_preference_inbound_unique" UNIQUE("inbound_message_id")
);
--> statement-breakpoint
ALTER TABLE "whatsapp_conversations" ADD COLUMN "automation_state" "whatsapp_automation_state" DEFAULT 'paused' NOT NULL;--> statement-breakpoint
ALTER TABLE "whatsapp_conversations" ADD COLUMN "automation_changed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "whatsapp_conversations" ADD COLUMN "automation_changed_by" text;--> statement-breakpoint
ALTER TABLE "whatsapp_conversations" ADD COLUMN "automation_reason" varchar(200);--> statement-breakpoint
ALTER TABLE "whatsapp_delivery_events" ADD CONSTRAINT "whatsapp_delivery_events_outbound_message_id_whatsapp_outbound_messages_id_fk" FOREIGN KEY ("outbound_message_id") REFERENCES "public"."whatsapp_outbound_messages"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "whatsapp_outbound_messages" ADD CONSTRAINT "whatsapp_outbound_messages_conversation_id_whatsapp_conversations_id_fk" FOREIGN KEY ("conversation_id") REFERENCES "public"."whatsapp_conversations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "whatsapp_outbound_messages" ADD CONSTRAINT "whatsapp_outbound_messages_lead_id_crm_leads_id_fk" FOREIGN KEY ("lead_id") REFERENCES "public"."crm_leads"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "whatsapp_outbound_messages" ADD CONSTRAINT "whatsapp_outbound_messages_contact_id_crm_contacts_id_fk" FOREIGN KEY ("contact_id") REFERENCES "public"."crm_contacts"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "whatsapp_outbound_messages" ADD CONSTRAINT "whatsapp_outbound_messages_sent_by_user_id_fk" FOREIGN KEY ("sent_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "whatsapp_preference_events" ADD CONSTRAINT "whatsapp_preference_events_conversation_id_whatsapp_conversations_id_fk" FOREIGN KEY ("conversation_id") REFERENCES "public"."whatsapp_conversations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "whatsapp_preference_events" ADD CONSTRAINT "whatsapp_preference_events_contact_id_crm_contacts_id_fk" FOREIGN KEY ("contact_id") REFERENCES "public"."crm_contacts"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "whatsapp_preference_events" ADD CONSTRAINT "whatsapp_preference_events_inbound_message_id_whatsapp_inbound_messages_id_fk" FOREIGN KEY ("inbound_message_id") REFERENCES "public"."whatsapp_inbound_messages"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "whatsapp_preference_events" ADD CONSTRAINT "whatsapp_preference_events_staff_user_id_user_id_fk" FOREIGN KEY ("staff_user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "whatsapp_delivery_outbound_idx" ON "whatsapp_delivery_events" USING btree ("outbound_message_id");--> statement-breakpoint
CREATE UNIQUE INDEX "whatsapp_outbound_provider_unique" ON "whatsapp_outbound_messages" USING btree ("waba_id","phone_number_id","provider_message_id") WHERE "whatsapp_outbound_messages"."provider_message_id" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "whatsapp_outbound_queue_idx" ON "whatsapp_outbound_messages" USING btree ("next_attempt_at","id") WHERE "whatsapp_outbound_messages"."status" = 'queued';--> statement-breakpoint
CREATE INDEX "whatsapp_outbound_leases_idx" ON "whatsapp_outbound_messages" USING btree ("lease_until","id") WHERE "whatsapp_outbound_messages"."status" = 'sending';--> statement-breakpoint
CREATE INDEX "whatsapp_outbound_history_idx" ON "whatsapp_outbound_messages" USING btree ("conversation_id","created_at","id");--> statement-breakpoint
CREATE INDEX "whatsapp_outbound_sync_idx" ON "whatsapp_outbound_messages" USING btree ("conversation_id","inbox_changed_at","id") WHERE "whatsapp_outbound_messages"."inbox_changed_at" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "whatsapp_preference_latest_idx" ON "whatsapp_preference_events" USING btree ("conversation_id","occurred_at","id");--> statement-breakpoint
ALTER TABLE "whatsapp_conversations" ADD CONSTRAINT "whatsapp_conversations_automation_changed_by_user_id_fk" FOREIGN KEY ("automation_changed_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE FUNCTION "track_whatsapp_outbound_change"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW.status IS NOT DISTINCT FROM OLD.status THEN
      RETURN NEW;
    END IF;
  END IF;

  -- Use the same commit-ordered conversation clock as the inbound change trigger.
  UPDATE whatsapp_conversations
  SET inbox_changed_at = greatest(clock_timestamp(), inbox_changed_at + interval '1 microsecond')
  WHERE id = NEW.conversation_id
  RETURNING inbox_changed_at INTO NEW.inbox_changed_at;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER "whatsapp_outbound_change"
BEFORE INSERT OR UPDATE OF "status" ON "whatsapp_outbound_messages"
FOR EACH ROW EXECUTE FUNCTION "track_whatsapp_outbound_change"();
