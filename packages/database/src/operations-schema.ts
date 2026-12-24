import { sql } from "drizzle-orm";
import {
  check,
  date,
  index,
  integer,
  numeric,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";

import { user } from "./schema.js";

export const paymentStatus = pgEnum("payment_status", [
  "pending",
  "verified",
  "rejected",
]);
export const paymentMethod = pgEnum("payment_method", [
  "bank_transfer",
  "cash",
  "card",
  "other",
]);

export const payments = pgTable(
  "finance_payments",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    reference: varchar("reference", { length: 80 }).notNull().unique(),
    payer: varchar("payer", { length: 160 }).notNull(),
    amountNgn: numeric("amount_ngn", { precision: 14, scale: 2 }).notNull(),
    method: paymentMethod("method").notNull(),
    paidOn: date("paid_on").notNull(),
    notes: text("notes"),
    status: paymentStatus("status").default("pending").notNull(),
    recordedBy: text("recorded_by").references(() => user.id, {
      onDelete: "set null",
    }),
    reviewedBy: text("reviewed_by").references(() => user.id, {
      onDelete: "set null",
    }),
    reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
    reviewNote: text("review_note"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    check("finance_payments_positive_amount", sql`${table.amountNgn} > 0`),
    index("finance_payments_paid_on_idx").on(table.paidOn),
    index("finance_payments_status_paid_on_idx").on(table.status, table.paidOn),
  ],
);

export const projectStatus = pgEnum("project_status", [
  "planned",
  "in_progress",
  "on_hold",
  "completed",
]);

export const projects = pgTable(
  "construction_projects",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    name: varchar("name", { length: 160 }).notNull(),
    location: varchar("location", { length: 160 }).notNull(),
    status: projectStatus("status").default("planned").notNull(),
    supervisorId: text("supervisor_id").references(() => user.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    index("construction_projects_supervisor_idx").on(table.supervisorId),
  ],
);

export const siteReports = pgTable(
  "construction_site_reports",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "restrict" }),
    reportOn: date("report_on").notNull(),
    percentComplete: integer("percent_complete").notNull(),
    notes: text("notes").notNull(),
    authorId: text("author_id").references(() => user.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    check(
      "construction_site_reports_completion_range",
      sql`${table.percentComplete} between 0 and 100`,
    ),
    index("construction_site_reports_project_date_idx").on(
      table.projectId,
      table.reportOn,
      table.createdAt,
    ),
    index("construction_site_reports_date_idx").on(table.reportOn),
  ],
);

export const employeeStatus = pgEnum("employee_status", [
  "active",
  "on_leave",
  "inactive",
]);

export const employees = pgTable(
  "hr_employees",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    employeeCode: varchar("employee_code", { length: 40 }).notNull().unique(),
    fullName: varchar("full_name", { length: 160 }).notNull(),
    workEmail: varchar("work_email", { length: 254 }),
    department: varchar("department", { length: 120 }).notNull(),
    jobTitle: varchar("job_title", { length: 120 }).notNull(),
    hiredOn: date("hired_on").notNull(),
    status: employeeStatus("status").default("active").notNull(),
    updatedBy: text("updated_by").references(() => user.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    index("hr_employees_status_idx").on(table.status),
    index("hr_employees_hired_on_idx").on(table.hiredOn),
  ],
);
