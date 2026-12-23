CREATE TYPE "public"."crm_activity_type" AS ENUM('created', 'updated', 'assigned', 'status_changed', 'note', 'phone_call', 'whatsapp_message', 'email', 'meeting', 'site_inspection', 'follow_up');--> statement-breakpoint
CREATE TYPE "public"."crm_contact_channel" AS ENUM('whatsapp', 'phone', 'email', 'website', 'social_media', 'in_person', 'other');--> statement-breakpoint
CREATE TYPE "public"."crm_lead_priority" AS ENUM('low', 'normal', 'high');--> statement-breakpoint
CREATE TYPE "public"."crm_lead_source" AS ENUM('meta_ads', 'google_ads', 'instagram', 'facebook', 'linkedin', 'youtube', 'website', 'referral', 'walk_in', 'organic_whatsapp', 'other', 'unknown');--> statement-breakpoint
CREATE TYPE "public"."crm_lead_status" AS ENUM('new', 'contacted', 'qualified', 'nurturing', 'unqualified', 'converted', 'lost');--> statement-breakpoint
CREATE TYPE "public"."crm_property_type" AS ENUM('land', 'apartment', 'house', 'commercial', 'other');--> statement-breakpoint
CREATE TABLE "crm_contacts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"full_name" varchar(200),
	"phone_e164" varchar(16),
	"email" varchar(320),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "crm_contacts_phone_e164_unique" UNIQUE("phone_e164"),
	CONSTRAINT "crm_contacts_email_unique" UNIQUE("email"),
	CONSTRAINT "crm_contacts_contact_method_check" CHECK (
        "crm_contacts"."phone_e164" IS NOT NULL
        OR
        "crm_contacts"."email" IS NOT NULL
      ),
	CONSTRAINT "crm_contacts_phone_format_check" CHECK (
        "crm_contacts"."phone_e164" IS NULL
        OR
        "crm_contacts"."phone_e164"
          ~ '^[+][1-9][0-9]{1,14}$'
      ),
	CONSTRAINT "crm_contacts_email_normalized_check" CHECK (
        "crm_contacts"."email" IS NULL
        OR (
          "crm_contacts"."email" = lower(trim("crm_contacts"."email"))
          AND length("crm_contacts"."email") > 0
        )
      )
);
--> statement-breakpoint
CREATE TABLE "crm_lead_activities" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"lead_id" uuid NOT NULL,
	"type" "crm_activity_type" NOT NULL,
	"description" text,
	"details" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"performed_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "crm_leads" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"contact_id" uuid NOT NULL,
	"status" "crm_lead_status" DEFAULT 'new' NOT NULL,
	"source" "crm_lead_source" DEFAULT 'unknown' NOT NULL,
	"channel" "crm_contact_channel" DEFAULT 'other' NOT NULL,
	"priority" "crm_lead_priority" DEFAULT 'normal' NOT NULL,
	"property_type" "crm_property_type",
	"property_interest" varchar(255),
	"preferred_location" varchar(255),
	"budget_min_ngn" numeric(18, 2),
	"budget_max_ngn" numeric(18, 2),
	"campaign_name" varchar(255),
	"assigned_to" text,
	"assigned_at" timestamp with time zone,
	"created_by" text,
	"last_contacted_at" timestamp with time zone,
	"next_follow_up_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"archived_at" timestamp with time zone,
	CONSTRAINT "crm_leads_budget_min_check" CHECK (
        "crm_leads"."budget_min_ngn" IS NULL
        OR "crm_leads"."budget_min_ngn" >= 0
      ),
	CONSTRAINT "crm_leads_budget_max_check" CHECK (
        "crm_leads"."budget_max_ngn" IS NULL
        OR "crm_leads"."budget_max_ngn" >= 0
      ),
	CONSTRAINT "crm_leads_budget_range_check" CHECK (
        "crm_leads"."budget_min_ngn" IS NULL
        OR "crm_leads"."budget_max_ngn" IS NULL
        OR "crm_leads"."budget_max_ngn"
          >= "crm_leads"."budget_min_ngn"
      )
);
--> statement-breakpoint
ALTER TABLE "crm_lead_activities" ADD CONSTRAINT "crm_lead_activities_lead_id_crm_leads_id_fk" FOREIGN KEY ("lead_id") REFERENCES "public"."crm_leads"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "crm_lead_activities" ADD CONSTRAINT "crm_lead_activities_performed_by_user_id_fk" FOREIGN KEY ("performed_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "crm_leads" ADD CONSTRAINT "crm_leads_contact_id_crm_contacts_id_fk" FOREIGN KEY ("contact_id") REFERENCES "public"."crm_contacts"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "crm_leads" ADD CONSTRAINT "crm_leads_assigned_to_user_id_fk" FOREIGN KEY ("assigned_to") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "crm_leads" ADD CONSTRAINT "crm_leads_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "crm_contacts_name_idx" ON "crm_contacts" USING btree ("full_name");--> statement-breakpoint
CREATE INDEX "crm_activities_lead_created_idx" ON "crm_lead_activities" USING btree ("lead_id","created_at");--> statement-breakpoint
CREATE INDEX "crm_activities_performed_by_idx" ON "crm_lead_activities" USING btree ("performed_by");--> statement-breakpoint
CREATE INDEX "crm_leads_contact_idx" ON "crm_leads" USING btree ("contact_id");--> statement-breakpoint
CREATE INDEX "crm_leads_assigned_to_idx" ON "crm_leads" USING btree ("assigned_to");--> statement-breakpoint
CREATE INDEX "crm_leads_status_idx" ON "crm_leads" USING btree ("status");--> statement-breakpoint
CREATE INDEX "crm_leads_source_idx" ON "crm_leads" USING btree ("source");--> statement-breakpoint
CREATE INDEX "crm_leads_follow_up_idx" ON "crm_leads" USING btree ("next_follow_up_at");--> statement-breakpoint
CREATE INDEX "crm_leads_created_at_idx" ON "crm_leads" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "crm_leads_assigned_status_idx" ON "crm_leads" USING btree ("assigned_to","status");