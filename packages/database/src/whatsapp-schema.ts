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
  uniqueIndex,
} from "drizzle-orm/pg-core";

import {
  crmLeads,
} from "./crm-schema.js";
import { user } from "./schema.js";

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
    ],
  );

export type WhatsAppInboundMessage =
  typeof whatsappInboundMessages.$inferSelect;

export type NewWhatsAppInboundMessage =
  typeof whatsappInboundMessages.$inferInsert;
