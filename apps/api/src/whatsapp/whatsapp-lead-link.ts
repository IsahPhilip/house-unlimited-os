import { crmSchema, whatsappSchema } from '@house-unlimited/database';
import { eq } from 'drizzle-orm';

import type { DatabaseService } from '../database/database.service.js';

const { crmLeads, crmLeadActivities } = crmSchema;
const { whatsappInboundMessages } = whatsappSchema;
type Transaction = Parameters<
  Parameters<DatabaseService['db']['transaction']>[0]
>[0];
type Message = typeof whatsappInboundMessages.$inferSelect;
type Lead = typeof crmLeads.$inferSelect;

type Review = {
  reviewedBy: string;
  reviewedAt: Date;
  action: 'link' | 'create_lead';
  note: string;
};

export function whatsappLeadAttribution(message: Message) {
  const isAd = message.referral?.source_type === 'ad';
  const rawSourceId = message.referral?.source_id;
  const adSourceId =
    isAd &&
    typeof rawSourceId === 'string' &&
    rawSourceId.trim().length > 0 &&
    rawSourceId.length <= 255
      ? rawSourceId.trim()
      : null;
  return {
    source: isAd ? ('meta_ads' as const) : ('unknown' as const),
    adSourceId,
  };
}

// The caller holds the inbound message lock and owns the lead write in this transaction.
export async function linkWhatsAppMessage(
  tx: Transaction,
  message: Message,
  lead: Lead,
  review?: Review,
) {
  const processedAt = review?.reviewedAt ?? new Date();
  await tx.insert(crmLeadActivities).values({
    leadId: lead.id,
    type: 'whatsapp_message',
    description:
      message.textContent?.trim() || `[${message.messageType} message]`,
    performedBy: review?.reviewedBy ?? null,
    details: {
      inboundMessageId: message.id,
      providerMessageId: message.providerMessageId,
      providerTimestamp: message.providerTimestamp.toISOString(),
      mediaId: message.mediaId,
      ...(review
        ? {
            reviewResolution: {
              conversationId: message.conversationId,
              action: review.action,
              note: review.note,
              originalReviewReason: message.reviewReason,
              resolvedAt: processedAt.toISOString(),
            },
          }
        : {}),
    },
    createdAt: message.providerTimestamp,
  });

  await tx
    .update(crmLeads)
    .set({
      lastContactedAt:
        lead.lastContactedAt && lead.lastContactedAt > message.providerTimestamp
          ? lead.lastContactedAt
          : message.providerTimestamp,
      updatedAt: processedAt,
    })
    .where(eq(crmLeads.id, lead.id));
  await tx
    .update(whatsappInboundMessages)
    .set({
      ...(review
        ? { reviewedBy: review.reviewedBy, reviewedAt: review.reviewedAt }
        : {}),
      leadId: lead.id,
      processingStatus: 'processed',
      processedAt,
      reviewReason: null,
    })
    .where(eq(whatsappInboundMessages.id, message.id));
}
