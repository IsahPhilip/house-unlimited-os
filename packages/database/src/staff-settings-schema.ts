import { sql } from "drizzle-orm";
import { boolean, check, customType, index, integer, pgTable, text, timestamp, uuid, varchar } from "drizzle-orm/pg-core";
import { user } from "./schema.js";

export const staffPreferences = pgTable("staff_preferences", {
  userId: text("user_id").primaryKey().references(() => user.id, { onDelete: "cascade" }),
  displayName: varchar("display_name", { length: 80 }),
  phone: varchar("phone", { length: 32 }),
  language: varchar("language", { length: 12 }).default("en-NG").notNull(),
  timezone: varchar("timezone", { length: 100 }).default("Africa/Lagos").notNull(),
  dateFormat: varchar("date_format", { length: 20 }).default("long").notNull(),
  timeFormat: varchar("time_format", { length: 8 }).default("24h").notNull(),
  theme: varchar("theme", { length: 12 }).default("system").notNull(),
  inApp: boolean("in_app").default(true).notNull(),
  newLeads: boolean("new_leads").default(true).notNull(),
  whatsapp: boolean("whatsapp").default(true).notNull(),
  assignments: boolean("assignments").default(true).notNull(),
  followUps: boolean("follow_ups").default(true).notNull(),
  showWorkspaceAvatar: boolean("show_workspace_avatar").default(true).notNull(),
  showSessionNetwork: boolean("show_session_network").default(false).notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

const bytea = customType<{ data: Buffer; driverData: Buffer }>({ dataType: () => "bytea" });

export const staffAvatars = pgTable("staff_avatars", {
  userId: text("user_id").primaryKey().references(() => user.id, { onDelete: "cascade" }),
  photo: bytea("photo").notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
}, (table) => [
  check("staff_avatars_photo_size", sql`octet_length(${table.photo}) between 1 and 524288`),
]);

export const staffActivity = pgTable("staff_account_activity", {
  id: uuid("id").defaultRandom().primaryKey(),
  userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
  action: varchar("action", { length: 48 }).notNull(),
  occurredAt: timestamp("occurred_at", { withTimezone: true }).defaultNow().notNull(),
}, (table) => [
  index("staff_account_activity_recent_idx").on(table.userId, table.occurredAt),
]);

export const workspaceCompany = pgTable("workspace_company", {
  id: integer("id").primaryKey().default(1),
  name: varchar("name", { length: 120 }).notNull(),
  email: varchar("email", { length: 254 }),
  phone: varchar("phone", { length: 32 }),
  address: varchar("address", { length: 240 }),
  website: varchar("website", { length: 500 }),
  updatedBy: text("updated_by").references(() => user.id, { onDelete: "set null" }),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
}, (table) => [
  check("workspace_company_singleton", sql`${table.id} = 1`),
]);
