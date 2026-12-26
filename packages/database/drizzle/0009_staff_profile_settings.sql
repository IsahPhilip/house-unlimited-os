CREATE TABLE "staff_account_activity" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"action" varchar(48) NOT NULL,
	"occurred_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "staff_avatars" (
	"user_id" text PRIMARY KEY NOT NULL,
	"photo" "bytea" NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "staff_avatars_photo_size" CHECK (octet_length("staff_avatars"."photo") between 1 and 524288)
);
--> statement-breakpoint
CREATE TABLE "staff_preferences" (
	"user_id" text PRIMARY KEY NOT NULL,
	"display_name" varchar(80),
	"phone" varchar(32),
	"language" varchar(12) DEFAULT 'en-NG' NOT NULL,
	"timezone" varchar(100) DEFAULT 'Africa/Lagos' NOT NULL,
	"date_format" varchar(20) DEFAULT 'long' NOT NULL,
	"time_format" varchar(8) DEFAULT '24h' NOT NULL,
	"theme" varchar(12) DEFAULT 'system' NOT NULL,
	"in_app" boolean DEFAULT true NOT NULL,
	"new_leads" boolean DEFAULT true NOT NULL,
	"whatsapp" boolean DEFAULT true NOT NULL,
	"assignments" boolean DEFAULT true NOT NULL,
	"follow_ups" boolean DEFAULT true NOT NULL,
	"show_workspace_avatar" boolean DEFAULT true NOT NULL,
	"show_session_network" boolean DEFAULT false NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "workspace_company" (
	"id" integer PRIMARY KEY DEFAULT 1 NOT NULL,
	"name" varchar(120) NOT NULL,
	"email" varchar(254),
	"phone" varchar(32),
	"address" varchar(240),
	"website" varchar(500),
	"updated_by" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "workspace_company_singleton" CHECK ("workspace_company"."id" = 1)
);
--> statement-breakpoint
ALTER TABLE "staff_account_activity" ADD CONSTRAINT "staff_account_activity_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "staff_avatars" ADD CONSTRAINT "staff_avatars_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "staff_preferences" ADD CONSTRAINT "staff_preferences_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workspace_company" ADD CONSTRAINT "workspace_company_updated_by_user_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "staff_account_activity_recent_idx" ON "staff_account_activity" USING btree ("user_id","occurred_at");