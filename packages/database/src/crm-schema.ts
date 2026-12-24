import {
  pgTable,
  pgEnum,
  uuid,
  varchar,
  text,
  numeric,
  timestamp,
  jsonb,
  index,
  check,
} from "drizzle-orm/pg-core";

import { sql } from "drizzle-orm";

import { user } from "./schema.js";

// ========================================
// ENUMS
// ========================================

export const leadStatusEnum = pgEnum(
  "crm_lead_status",
  [
    "new",
    "contacted",
    "qualified",
    "nurturing",
    "unqualified",
    "converted",
    "lost",
  ],
);

export const leadSourceEnum = pgEnum(
  "crm_lead_source",
  [
    "meta_ads",
    "google_ads",
    "instagram",
    "facebook",
    "linkedin",
    "youtube",
    "website",
    "referral",
    "walk_in",
    "organic_whatsapp",
    "other",
    "unknown",
  ],
);

export const contactChannelEnum = pgEnum(
  "crm_contact_channel",
  [
    "whatsapp",
    "phone",
    "email",
    "website",
    "social_media",
    "in_person",
    "other",
  ],
);

export const propertyTypeEnum = pgEnum(
  "crm_property_type",
  [
    "land",
    "apartment",
    "house",
    "commercial",
    "other",
  ],
);

export const leadPriorityEnum = pgEnum(
  "crm_lead_priority",
  [
    "low",
    "normal",
    "high",
  ],
);

export const activityTypeEnum = pgEnum(
  "crm_activity_type",
  [
    "created",
    "updated",
    "assigned",
    "status_changed",
    "note",
    "phone_call",
    "whatsapp_message",
    "email",
    "meeting",
    "site_inspection",
    "follow_up",
  ],
);

// ========================================
// CONTACTS
// ========================================

export const crmContacts = pgTable(
  "crm_contacts",
  {
    id: uuid("id")
      .primaryKey()
      .defaultRandom(),

    fullName: varchar("full_name", {
      length: 200,
    }),

    phoneE164: varchar("phone_e164", {
      length: 16,
    }).unique(),

    email: varchar("email", {
      length: 320,
    }).unique(),

    createdAt: timestamp("created_at", {
      withTimezone: true,
    })
      .defaultNow()
      .notNull(),

    updatedAt: timestamp("updated_at", {
      withTimezone: true,
    })
      .defaultNow()
      .notNull(),
  },

  (table) => [
    index("crm_contacts_name_idx")
      .on(table.fullName),

    check(
      "crm_contacts_contact_method_check",
      sql`
        ${table.phoneE164} IS NOT NULL
        OR
        ${table.email} IS NOT NULL
      `,
    ),

    check(
      "crm_contacts_phone_format_check",
      sql`
        ${table.phoneE164} IS NULL
        OR
        ${table.phoneE164}
          ~ '^[+][1-9][0-9]{1,14}$'
      `,
    ),

    check(
      "crm_contacts_email_normalized_check",
      sql`
        ${table.email} IS NULL
        OR (
          ${table.email} = lower(trim(${table.email}))
          AND length(${table.email}) > 0
        )
      `,
    ),
  ],
);

// ========================================
// LEADS
// ========================================

export const crmLeads = pgTable(
  "crm_leads",
  {
    id: uuid("id")
      .primaryKey()
      .defaultRandom(),

    contactId: uuid("contact_id")
      .notNull()
      .references(
        () => crmContacts.id,
        {
          onDelete: "restrict",
        },
      ),

    status: leadStatusEnum("status")
      .default("new")
      .notNull(),

    source: leadSourceEnum("source")
      .default("unknown")
      .notNull(),

    channel: contactChannelEnum("channel")
      .default("other")
      .notNull(),

    priority: leadPriorityEnum("priority")
      .default("normal")
      .notNull(),

    propertyType: propertyTypeEnum(
      "property_type",
    ),

    propertyInterest: varchar(
      "property_interest",
      {
        length: 255,
      },
    ),

    preferredLocation: varchar(
      "preferred_location",
      {
        length: 255,
      },
    ),

    budgetMinNgn: numeric("budget_min_ngn", {
      precision: 18,
      scale: 2,
    }),

    budgetMaxNgn: numeric("budget_max_ngn", {
      precision: 18,
      scale: 2,
    }),

    campaignName: varchar("campaign_name", {
      length: 255,
    }),

    whatsappAdSourceId: varchar("whatsapp_ad_source_id", {
      length: 255,
    }),

    assignedTo: text("assigned_to")
      .references(
        () => user.id,
        {
          onDelete: "set null",
        },
      ),

    assignedAt: timestamp("assigned_at", {
      withTimezone: true,
    }),

    createdBy: text("created_by")
      .references(
        () => user.id,
        {
          onDelete: "set null",
        },
      ),

    lastContactedAt: timestamp(
      "last_contacted_at",
      {
        withTimezone: true,
      },
    ),

    nextFollowUpAt: timestamp(
      "next_follow_up_at",
      {
        withTimezone: true,
      },
    ),

    createdAt: timestamp("created_at", {
      withTimezone: true,
    })
      .defaultNow()
      .notNull(),

    updatedAt: timestamp("updated_at", {
      withTimezone: true,
    })
      .defaultNow()
      .notNull(),

    archivedAt: timestamp("archived_at", {
      withTimezone: true,
    }),
  },

  (table) => [
    index("crm_leads_contact_idx")
      .on(table.contactId),

    index("crm_leads_assigned_to_idx")
      .on(table.assignedTo),

    index("crm_leads_status_idx")
      .on(table.status),

    index("crm_leads_source_idx")
      .on(table.source),

    index("crm_leads_follow_up_idx")
      .on(table.nextFollowUpAt),

    index("crm_leads_created_at_idx")
      .on(table.createdAt),

    index("crm_leads_assigned_status_idx")
      .on(table.assignedTo, table.status),

    check(
      "crm_leads_budget_min_check",
      sql`
        ${table.budgetMinNgn} IS NULL
        OR ${table.budgetMinNgn} >= 0
      `,
    ),

    check(
      "crm_leads_budget_max_check",
      sql`
        ${table.budgetMaxNgn} IS NULL
        OR ${table.budgetMaxNgn} >= 0
      `,
    ),

    check(
      "crm_leads_budget_range_check",
      sql`
        ${table.budgetMinNgn} IS NULL
        OR ${table.budgetMaxNgn} IS NULL
        OR ${table.budgetMaxNgn}
          >= ${table.budgetMinNgn}
      `,
    ),
  ],
);

// ========================================
// LEAD ACTIVITIES
// ========================================

export const crmLeadActivities = pgTable(
  "crm_lead_activities",
  {
    id: uuid("id")
      .primaryKey()
      .defaultRandom(),

    leadId: uuid("lead_id")
      .notNull()
      .references(
        () => crmLeads.id,
        {
          onDelete: "restrict",
        },
      ),

    type: activityTypeEnum("type")
      .notNull(),

    description: text("description"),

    details: jsonb("details")
      .$type<Record<string, unknown>>()
      .default({})
      .notNull(),

    performedBy: text("performed_by")
      .references(
        () => user.id,
        {
          onDelete: "set null",
        },
      ),

    createdAt: timestamp("created_at", {
      withTimezone: true,
    })
      .defaultNow()
      .notNull(),
  },

  (table) => [
    index("crm_activities_lead_created_idx")
      .on(table.leadId, table.createdAt),

    index("crm_activities_performed_by_idx")
      .on(table.performedBy),
  ],
);

// ========================================
// TYPES
// ========================================

export type Contact =
  typeof crmContacts.$inferSelect;

export type NewContact =
  typeof crmContacts.$inferInsert;

export type Lead =
  typeof crmLeads.$inferSelect;

export type NewLead =
  typeof crmLeads.$inferInsert;

export type LeadActivity =
  typeof crmLeadActivities.$inferSelect;

export type NewLeadActivity =
  typeof crmLeadActivities.$inferInsert;