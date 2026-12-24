import { Injectable, Logger } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { Cron } from "@nestjs/schedule";

import {
  and,
  asc,
  eq,
  inArray,
  isNull,
  lte,
} from "drizzle-orm";

import { parsePhoneNumberFromString } from "libphonenumber-js";

import {
  crmSchema,
  whatsappSchema,
} from "@house-unlimited/database";

import { DatabaseService } from "../database/database.service.js";

const {
  crmContacts,
  crmLeads,
  crmLeadActivities,
} = crmSchema;

const { whatsappInboundMessages } = whatsappSchema;

type Db = DatabaseService["db"];

type Transaction = Parameters<
  Parameters<Db["transaction"]>[0]
>[0];

type InboundMessage =
  typeof whatsappInboundMessages.$inferSelect;

const ACTIVE_STATUSES = [
  "new",
  "contacted",
  "qualified",
  "nurturing",
] as const;

@Injectable()
export class WhatsAppProcessorService {
  private readonly logger = new Logger(
    WhatsAppProcessorService.name,
  );

  private readonly maxAttempts = 5;

  constructor(
    private readonly database: DatabaseService,
    private readonly config: ConfigService,
  ) {}

  private isEnabled(): boolean {
    return (
      this.config.get<string>(
        "WHATSAPP_PROCESSOR_ENABLED",
      ) === "true" &&
      this.config.get<string>(
        "WHATSAPP_WEBHOOK_ENABLED",
      ) === "true"
    );
  }

  private pendingCondition() {
    return and(
      eq(
        whatsappInboundMessages.processingStatus,
        "pending",
      ),
      lte(
        whatsappInboundMessages.nextAttemptAt,
        new Date(),
      ),
      eq(
        whatsappInboundMessages.wabaId,
        this.config.getOrThrow<string>(
          "WHATSAPP_WABA_ID",
        ),
      ),
      eq(
        whatsappInboundMessages.phoneNumberId,
        this.config.getOrThrow<string>(
          "WHATSAPP_PHONE_NUMBER_ID",
        ),
      ),
    );
  }

  @Cron("*/10 * * * * *", {
    name: "whatsapp-inbound-processor",
    waitForCompletion: true,
  })
  async processPendingMessages(): Promise<void> {
    if (!this.isEnabled()) return;

    try {
      const messages = await this.database.db
        .select({
          id: whatsappInboundMessages.id,
        })
        .from(whatsappInboundMessages)
        .where(this.pendingCondition())
        .orderBy(
          asc(whatsappInboundMessages.providerTimestamp),
          asc(whatsappInboundMessages.receivedAt),
          asc(whatsappInboundMessages.id),
        )
        .limit(25);

      for (const message of messages) {
        try {
          await this.processMessage(message.id);
        } catch {
          this.logger.warn(
            `WhatsApp processing failed: ${message.id}`,
          );

          try {
            await this.recordFailure(message.id);
          } catch {
            this.logger.warn(
              `Unable to record retry: ${message.id}`,
            );
          }
        }
      }
    } catch {
      this.logger.error(
        "Unable to process pending WhatsApp messages.",
      );
    }
  }

  private normalizePhone(
    senderId: string,
  ): string | null {
    const digits = senderId.trim().replace(/^\+/, "");

    if (!/^[1-9]\d{5,14}$/.test(digits)) {
      return null;
    }

    const phone = parsePhoneNumberFromString(
      `+${digits}`,
    );

    if (!phone?.isValid()) {
      return null;
    }

    return phone.number;
  }

  private async processMessage(
    messageId: string,
  ): Promise<void> {
    await this.database.db.transaction(async (tx) => {
      const [message] = await tx
        .select()
        .from(whatsappInboundMessages)
        .where(
          and(
            eq(whatsappInboundMessages.id, messageId),
            this.pendingCondition(),
          ),
        )
        .limit(1)
        .for("update", { skipLocked: true });

      if (!message) return;

      const supportedTypes = [
        "text",
        "image",
        "video",
        "audio",
        "document",
        "sticker",
        "button",
        "interactive",
      ];

      if (
        !supportedTypes.includes(message.messageType) ||
        (!message.textContent?.trim() && !message.mediaId)
      ) {
        await this.markForReview(
          tx,
          message.id,
          "unsupported_or_empty_message",
        );

        return;
      }

      const phone = this.normalizePhone(
        message.senderId,
      );

      if (!phone) {
        await this.markForReview(
          tx,
          message.id,
          "unverified_phone_number",
        );

        return;
      }

      const contact = await this.findOrCreateContact(
        tx,
        phone,
        message.senderName,
      );

      const activeLeads = await tx
        .select()
        .from(crmLeads)
        .where(
          and(
            eq(crmLeads.contactId, contact.id),
            isNull(crmLeads.archivedAt),
            inArray(
              crmLeads.status,
              [...ACTIVE_STATUSES],
            ),
          ),
        )
        .orderBy(asc(crmLeads.id))
        .for("update");

      const { source, adSourceId } =
        this.getAttribution(message);

      let lead: typeof crmLeads.$inferSelect;

      if (activeLeads.length > 0) {
        const matchingLeads =
          source === "meta_ads"
            ? activeLeads.filter(
                (item) =>
                  adSourceId !== null &&
                  item.whatsappAdSourceId === adSourceId,
              )
            : activeLeads;

        if (matchingLeads.length !== 1) {
          await this.markForReview(
            tx,
            message.id,
            "ambiguous_active_lead",
          );

          return;
        }

        lead = matchingLeads[0]!;
      } else {
        const [previousLead] = await tx
          .select({
            id: crmLeads.id,
          })
          .from(crmLeads)
          .where(
            eq(crmLeads.contactId, contact.id),
          )
          .limit(1);

        if (previousLead) {
          await this.markForReview(
            tx,
            message.id,
            "previous_lead_requires_review",
          );

          return;
        }

        const [createdLead] = await tx
          .insert(crmLeads)
          .values({
            contactId: contact.id,
            source,
            channel: "whatsapp",
            status: "new",
            priority: "normal",
            whatsappAdSourceId: adSourceId,
            assignedTo: null,
            createdBy: null,
          })
          .returning();

        if (!createdLead) {
          throw new Error("Lead creation failed");
        }

        lead = createdLead;

        await tx.insert(crmLeadActivities).values({
          leadId: lead.id,
          type: "created",
          description:
            "Lead automatically created from WhatsApp",
          performedBy: null,
          details: {
            inboundMessageId: message.id,
            source: lead.source,
          },
        });
      }

      await tx.insert(crmLeadActivities).values({
        leadId: lead.id,
        type: "whatsapp_message",
        description:
          message.textContent?.trim() ||
          `[${message.messageType} message]`,
        performedBy: null,
        details: {
          inboundMessageId: message.id,
          providerMessageId: message.providerMessageId,
          providerTimestamp:
            message.providerTimestamp.toISOString(),
          mediaId: message.mediaId,
        },
        createdAt: message.providerTimestamp,
      });

      const latestContact =
        lead.lastContactedAt &&
        lead.lastContactedAt > message.providerTimestamp
          ? lead.lastContactedAt
          : message.providerTimestamp;

      await tx
        .update(crmLeads)
        .set({
          lastContactedAt: latestContact,
          updatedAt: new Date(),
        })
        .where(eq(crmLeads.id, lead.id));

      await tx
        .update(whatsappInboundMessages)
        .set({
          leadId: lead.id,
          processingStatus: "processed",
          processedAt: new Date(),
          reviewReason: null,
        })
        .where(
          eq(whatsappInboundMessages.id, message.id),
        );
    });
  }

  private async findOrCreateContact(
    tx: Transaction,
    phone: string,
    senderName: string | null,
  ) {
    await tx
      .insert(crmContacts)
      .values({
        phoneE164: phone,
        fullName: senderName?.trim() || null,
      })
      .onConflictDoNothing({
        target: crmContacts.phoneE164,
      });

    const [contact] = await tx
      .select()
      .from(crmContacts)
      .where(eq(crmContacts.phoneE164, phone))
      .limit(1)
      .for("update");

    if (!contact) {
      throw new Error("Contact lookup failed");
    }

    return contact;
  }

  private getAttribution(message: InboundMessage): {
    source: "meta_ads" | "unknown";
    adSourceId: string | null;
  } {
    const referral = message.referral;

    const isAd = referral?.source_type === "ad";

    const rawSourceId = referral?.source_id;

    const adSourceId =
      isAd &&
      typeof rawSourceId === "string" &&
      rawSourceId.trim().length > 0 &&
      rawSourceId.length <= 255
        ? rawSourceId.trim()
        : null;

    return {
      source: isAd ? "meta_ads" : "unknown",
      adSourceId,
    };
  }

  private async markForReview(
    tx: Transaction,
    messageId: string,
    reason: string,
  ): Promise<void> {
    await tx
      .update(whatsappInboundMessages)
      .set({
        processingStatus: "needs_review",
        reviewReason: reason,
      })
      .where(
        eq(whatsappInboundMessages.id, messageId),
      );
  }

  private async recordFailure(
    messageId: string,
  ): Promise<void> {
    await this.database.db.transaction(async (tx) => {
      const [message] = await tx
        .select()
        .from(whatsappInboundMessages)
        .where(
          and(
            eq(whatsappInboundMessages.id, messageId),
            this.pendingCondition(),
          ),
        )
        .limit(1)
        .for("update", { skipLocked: true });

      if (!message) return;

      const attempts = message.attemptCount + 1;

      const exhausted = attempts >= this.maxAttempts;

      const delay = Math.min(
        300,
        10 * 2 ** (attempts - 1),
      );

      await tx
        .update(whatsappInboundMessages)
        .set({
          attemptCount: attempts,
          nextAttemptAt: new Date(
            Date.now() + delay * 1000,
          ),
          processingStatus: exhausted
            ? "needs_review"
            : "pending",
          reviewReason: exhausted
            ? "processing_failed"
            : null,
        })
        .where(
          eq(whatsappInboundMessages.id, messageId),
        );
    });
  }
}