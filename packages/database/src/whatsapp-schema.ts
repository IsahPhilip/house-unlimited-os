import { sql } from "drizzle-orm";
import {
  pgTable,
  pgEnum,
  uuid,
  integer,
  varchar,
  text,
  timestamp,
  jsonb,
  index,
  foreignKey,
  primaryKey,
  unique,
  uniqueIndex,
} from "drizzle-orm/pg-core";

import {
  crmContacts,
  crmLeads,
} from "./crm-schema.js";
import { user } from "./schema.js";

export const whatsappSenderIdentityType = pgEnum("whatsapp_sender_identity_type", [
  "phone",
  "bsuid",
  "unresolved",
]);

export const whatsappConversations = pgTable("whatsapp_conversations", {
  id: uuid("id").defaultRandom().primaryKey(),
  wabaId: varchar("waba_id", { length: 100 }).notNull(),
  phoneNumberId: varchar("phone_number_id", { length: 100 }).notNull(),
  senderIdentityType: whatsappSenderIdentityType("sender_identity_type").notNull(),
  senderIdentityKey: varchar("sender_identity_key", { length: 512 }).notNull(),
  senderName: varchar("sender_name", { length: 200 }),
  contactId: uuid("contact_id").references(() => crmContacts.id, { onDelete: "set null" }),
  lastMessageAt: timestamp("last_message_at", { withTimezone: true }),
  inboxChangedAt: timestamp("inbox_changed_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
}, (table) => [
  unique("whatsapp_conversation_identity_unique")
    .on(table.wabaId, table.phoneNumberId, table.senderIdentityType, table.senderIdentityKey),
  index("whatsapp_conversations_recent_idx").on(table.wabaId, table.phoneNumberId, table.lastMessageAt, table.id),
  index("whatsapp_conversations_contact_idx").on(table.contactId),
]);

// ========================================
// MESSAGE PROCESSING STATUS
// ========================================

export const whatsappProcessingStatus =
  pgEnum(
    "whatsapp_processing_status",
    [
      "pending",
      "processed",
      "needs_review",
      "dismissed",
    ],
  );

// ========================================
// INCOMING WHATSAPP MESSAGES
// ========================================

export const whatsappInboundMessages =
  pgTable(
    "whatsapp_inbound_messages",
    {
      id: uuid("id")
        .primaryKey()
        .defaultRandom(),

      providerMessageId: varchar(
        "provider_message_id",
        {
          length: 512,
        },
      ).notNull(),

      wabaId: varchar("waba_id", {
        length: 100,
      }).notNull(),

      phoneNumberId: varchar(
        "phone_number_id",
        {
          length: 100,
        },
      ).notNull(),

      senderId: varchar(
        "sender_id",
        {
          length: 255,
        },
      ).notNull(),

      senderName: varchar(
        "sender_name",
        {
          length: 200,
        },
      ),

      conversationId: uuid("conversation_id"),
      senderIdentityType: whatsappSenderIdentityType("sender_identity_type"),
      senderIdentityKey: varchar("sender_identity_key", { length: 512 }),
      senderBsuid: varchar("sender_bsuid", { length: 255 }),
      senderParentBsuid: varchar("sender_parent_bsuid", { length: 255 }),
      senderUsername: varchar("sender_username", { length: 255 }),

      attemptCount: integer("attempt_count")
        .default(0)
        .notNull(),

      nextAttemptAt: timestamp("next_attempt_at", {
        withTimezone: true,
      })
        .defaultNow()
        .notNull(),

      reviewReason: varchar("review_reason", {
        length: 100,
      }),

      reviewedBy: text("reviewed_by").references(() => user.id, {
        onDelete: "set null",
      }),

      reviewedAt: timestamp("reviewed_at", {
        withTimezone: true,
      }),

      messageType: varchar(
        "message_type",
        {
          length: 50,
        },
      ).notNull(),

      textContent: text("text_content"),

      mediaId: varchar("media_id", {
        length: 255,
      }),

      referral: jsonb("referral")
        .$type<Record<string, unknown>>(),

      providerTimestamp: timestamp(
        "provider_timestamp",
        {
          withTimezone: true,
        },
      ).notNull(),

      receivedAt: timestamp(
        "received_at",
        {
          withTimezone: true,
        },
      )
        .defaultNow()
        .notNull(),

      inboxChangedAt: timestamp("inbox_changed_at", { withTimezone: true }),

      leadId: uuid("lead_id")
        .references(
          () => crmLeads.id,
          {
            onDelete: "restrict",
          },
        ),

      processingStatus:
        whatsappProcessingStatus(
          "processing_status",
        )
          .default("pending")
          .notNull(),

      processedAt: timestamp(
        "processed_at",
        {
          withTimezone: true,
        },
      ),
    },

    (table) => [
      uniqueIndex(
        "whatsapp_provider_message_unique",
      ).on(
        table.phoneNumberId,
        table.providerMessageId,
      ),

      index(
        "whatsapp_processing_queue_idx",
      ).on(
        table.processingStatus,
        table.receivedAt,
      ),

      index(
        "whatsapp_sender_idx",
      ).on(
        table.phoneNumberId,
        table.senderId,
        table.providerTimestamp,
      ),

      index("whatsapp_inbound_processing_due_idx").on(
        table.processingStatus,
        table.nextAttemptAt,
        table.receivedAt,
      ),

      index(
        "whatsapp_lead_idx",
      ).on(table.leadId),
      foreignKey({
        name: "whatsapp_inbound_conversation_fk",
        columns: [table.conversationId],
        foreignColumns: [whatsappConversations.id],
      }).onDelete("restrict"),
      index("whatsapp_conversation_messages_idx")
        .on(table.conversationId, table.providerTimestamp, table.receivedAt, table.id),
      index("whatsapp_conversation_sync_idx")
        .on(table.conversationId, table.inboxChangedAt, table.id)
        .where(sql`${table.inboxChangedAt} IS NOT NULL`),
      index("whatsapp_inbox_received_idx")
        .on(table.receivedAt, table.id)
        .where(sql`${table.conversationId} IS NOT NULL`),
      index("whatsapp_inbound_recent_idx")
        .on(table.wabaId, table.phoneNumberId, table.providerTimestamp, table.id),
      index("whatsapp_lead_messages_idx")
        .on(table.leadId, table.providerTimestamp, table.id).where(sql`${table.leadId} IS NOT NULL`),
      index("whatsapp_inbound_unlinked_idx")
        .on(table.receivedAt, table.id).where(sql`${table.conversationId} IS NULL`),
    ],
  );

export const whatsappMessageReads = pgTable("whatsapp_message_reads", {
  inboundMessageId: uuid("inbound_message_id").notNull(),
  staffUserId: text("staff_user_id").notNull()
    .references(() => user.id, { onDelete: "cascade" }),
  readAt: timestamp("read_at", { withTimezone: true }).defaultNow().notNull(),
}, (table) => [
  primaryKey({ columns: [table.inboundMessageId, table.staffUserId] }),
  foreignKey({
    name: "whatsapp_message_reads_inbound_fk",
    columns: [table.inboundMessageId],
    foreignColumns: [whatsappInboundMessages.id],
  }).onDelete("cascade"),
  index("whatsapp_message_reads_staff_idx").on(table.staffUserId, table.inboundMessageId),
]);

export type WhatsAppInboundMessage =
  typeof whatsappInboundMessages.$inferSelect;

export type NewWhatsAppInboundMessage =
  typeof whatsappInboundMessages.$inferInsert;
