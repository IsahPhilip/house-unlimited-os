ALTER TABLE "whatsapp_conversations" ADD COLUMN "inbox_changed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "whatsapp_inbound_messages" ADD COLUMN "inbox_changed_at" timestamp with time zone;--> statement-breakpoint
CREATE INDEX "whatsapp_conversation_sync_idx" ON "whatsapp_inbound_messages" USING btree ("conversation_id","inbox_changed_at","id") WHERE "whatsapp_inbound_messages"."inbox_changed_at" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "whatsapp_inbox_received_idx" ON "whatsapp_inbound_messages" USING btree ("received_at","id") WHERE "whatsapp_inbound_messages"."conversation_id" IS NOT NULL;--> statement-breakpoint
CREATE FUNCTION "track_whatsapp_inbox_change"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.conversation_id IS NULL THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF (NEW.conversation_id, NEW.lead_id, NEW.processing_status)
       IS NOT DISTINCT FROM (OLD.conversation_id, OLD.lead_id, OLD.processing_status) THEN
      RETURN NEW;
    END IF;
  END IF;

  -- Serialize changes within the conversation through commit.
  UPDATE whatsapp_conversations
  SET inbox_changed_at = greatest(clock_timestamp(), inbox_changed_at + interval '1 microsecond')
  WHERE id = NEW.conversation_id
  RETURNING inbox_changed_at INTO NEW.inbox_changed_at;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER "whatsapp_inbox_change"
BEFORE INSERT OR UPDATE OF "conversation_id", "lead_id", "processing_status"
ON "whatsapp_inbound_messages"
FOR EACH ROW EXECUTE FUNCTION "track_whatsapp_inbox_change"();
