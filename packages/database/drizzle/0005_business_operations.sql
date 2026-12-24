CREATE TYPE "public"."employee_status" AS ENUM('active', 'on_leave', 'inactive');--> statement-breakpoint
CREATE TYPE "public"."payment_method" AS ENUM('bank_transfer', 'cash', 'card', 'other');--> statement-breakpoint
CREATE TYPE "public"."payment_status" AS ENUM('pending', 'verified', 'rejected');--> statement-breakpoint
CREATE TYPE "public"."project_status" AS ENUM('planned', 'in_progress', 'on_hold', 'completed');--> statement-breakpoint
CREATE TABLE "hr_employees" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"employee_code" varchar(40) NOT NULL,
	"full_name" varchar(160) NOT NULL,
	"work_email" varchar(254),
	"department" varchar(120) NOT NULL,
	"job_title" varchar(120) NOT NULL,
	"hired_on" date NOT NULL,
	"status" "employee_status" DEFAULT 'active' NOT NULL,
	"updated_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "hr_employees_employee_code_unique" UNIQUE("employee_code")
);
--> statement-breakpoint
CREATE TABLE "finance_payments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"reference" varchar(80) NOT NULL,
	"payer" varchar(160) NOT NULL,
	"amount_ngn" numeric(14, 2) NOT NULL,
	"method" "payment_method" NOT NULL,
	"paid_on" date NOT NULL,
	"notes" text,
	"status" "payment_status" DEFAULT 'pending' NOT NULL,
	"recorded_by" text,
	"reviewed_by" text,
	"reviewed_at" timestamp with time zone,
	"review_note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "finance_payments_reference_unique" UNIQUE("reference"),
	CONSTRAINT "finance_payments_positive_amount" CHECK ("finance_payments"."amount_ngn" > 0)
);
--> statement-breakpoint
CREATE TABLE "construction_projects" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" varchar(160) NOT NULL,
	"location" varchar(160) NOT NULL,
	"status" "project_status" DEFAULT 'planned' NOT NULL,
	"supervisor_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "construction_site_reports" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"project_id" uuid NOT NULL,
	"report_on" date NOT NULL,
	"percent_complete" integer NOT NULL,
	"notes" text NOT NULL,
	"author_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "construction_site_reports_completion_range" CHECK ("construction_site_reports"."percent_complete" between 0 and 100)
);
--> statement-breakpoint
ALTER TABLE "hr_employees" ADD CONSTRAINT "hr_employees_updated_by_user_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "finance_payments" ADD CONSTRAINT "finance_payments_recorded_by_user_id_fk" FOREIGN KEY ("recorded_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "finance_payments" ADD CONSTRAINT "finance_payments_reviewed_by_user_id_fk" FOREIGN KEY ("reviewed_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "construction_projects" ADD CONSTRAINT "construction_projects_supervisor_id_user_id_fk" FOREIGN KEY ("supervisor_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "construction_site_reports" ADD CONSTRAINT "construction_site_reports_project_id_construction_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."construction_projects"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "construction_site_reports" ADD CONSTRAINT "construction_site_reports_author_id_user_id_fk" FOREIGN KEY ("author_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "hr_employees_status_idx" ON "hr_employees" USING btree ("status");--> statement-breakpoint
CREATE INDEX "hr_employees_hired_on_idx" ON "hr_employees" USING btree ("hired_on");--> statement-breakpoint
CREATE INDEX "finance_payments_paid_on_idx" ON "finance_payments" USING btree ("paid_on");--> statement-breakpoint
CREATE INDEX "finance_payments_status_paid_on_idx" ON "finance_payments" USING btree ("status","paid_on");--> statement-breakpoint
CREATE INDEX "construction_projects_supervisor_idx" ON "construction_projects" USING btree ("supervisor_id");--> statement-breakpoint
CREATE INDEX "construction_site_reports_project_date_idx" ON "construction_site_reports" USING btree ("project_id","report_on","created_at");--> statement-breakpoint
CREATE INDEX "construction_site_reports_date_idx" ON "construction_site_reports" USING btree ("report_on");