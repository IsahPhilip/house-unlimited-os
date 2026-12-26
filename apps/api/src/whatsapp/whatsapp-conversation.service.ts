import { Injectable } from '@nestjs/common';
import { crmSchema, whatsappSchema } from '@house-unlimited/database';
import type { createDatabase } from '@house-unlimited/database';
import { and, asc, count, eq, isNotNull, isNull, sql } from 'drizzle-orm';

import { resolveSenderIdentity } from './whatsapp-identity.js';

const {
  whatsappConversations: conversations,
  whatsappInboundMessages: messages,
} = whatsappSchema;
const { crmContacts, crmLeads } = crmSchema;

type Database = ReturnType<typeof createDatabase>['db'];
type Transaction = Parameters<Parameters<Database['transaction']>[0]>[0];
type Message = typeof messages.$inferSelect;
type Conversation = typeof conversations.$inferInsert;

const associationFields = {
  id: messages.id,
  providerMessageId: messages.providerMessageId,
  providerTimestamp: messages.providerTimestamp,
  wabaId: messages.wabaId,
  phoneNumberId: messages.phoneNumberId,
  senderId: messages.senderId,
  senderName: messages.senderName,
  senderIdentityType: messages.senderIdentityType,
  senderIdentityKey: messages.senderIdentityKey,
  senderBsuid: messages.senderBsuid,
  senderParentBsuid: messages.senderParentBsuid,
  processingStatus: messages.processingStatus,
};

type MessageForAssociation = Pick<Message, keyof typeof associationFields>;

function identityForMessage(message: MessageForAssociation) {
  return message.senderIdentityType && message.senderIdentityKey
    ? {
        senderIdentityType: message.senderIdentityType,
        senderIdentityKey: message.senderIdentityKey,
      }
    : resolveSenderIdentity(
        message.providerMessageId,
        message.senderId,
        message.senderBsuid,
        message.senderParentBsuid,
      );
}

@Injectable()
export class WhatsAppConversationService {
  async findOrCreateConversation(
    tx: Transaction,
    input: Pick<
      Conversation,
      | 'wabaId'
      | 'phoneNumberId'
      | 'senderIdentityType'
      | 'senderIdentityKey'
      | 'senderName'
      | 'lastMessageAt'
    >,
  ) {
    const [conversation] = await tx
      .insert(conversations)
      .values(input)
      .onConflictDoUpdate({
        target: [
          conversations.wabaId,
          conversations.phoneNumberId,
          conversations.senderIdentityType,
          conversations.senderIdentityKey,
        ],
        set: {
          lastMessageAt: sql`greatest(${conversations.lastMessageAt}, excluded.last_message_at)`,
          senderName: sql`case
          when excluded.sender_name is not null and (
            ${conversations.senderName} is null or ${conversations.lastMessageAt} is null
            or excluded.last_message_at >= ${conversations.lastMessageAt}
          ) then excluded.sender_name
          else ${conversations.senderName}
        end`,
          updatedAt: new Date(),
        },
      })
      .returning({ id: conversations.id });
    return conversation.id;
  }

  async associateMessage(tx: Transaction, message: MessageForAssociation) {
    const identity = identityForMessage(message);

    const conversationId = await this.findOrCreateConversation(tx, {
      ...identity,
      wabaId: message.wabaId,
      phoneNumberId: message.phoneNumberId,
      senderName: message.senderName,
      lastMessageAt: message.providerTimestamp,
    });

    const review =
      message.processingStatus === 'pending' &&
      identity.senderIdentityType !== 'phone'
        ? {
            processingStatus: 'needs_review' as const,
            reviewReason:
              identity.senderIdentityType === 'unresolved'
                ? 'unresolved_sender_identity'
                : 'unverified_phone_number',
          }
        : {};

    await tx
      .update(messages)
      .set({ ...identity, ...review, conversationId })
      .where(eq(messages.id, message.id));
    return { ...identity, conversationId };
  }

  async associateVerifiedContact(
    tx: Transaction,
    conversationId: string | null,
    contact: { id: string; phoneE164: string | null },
  ) {
    if (!conversationId || !contact.phoneE164) return;

    await tx
      .update(conversations)
      .set({ contactId: contact.id, updatedAt: new Date() })
      .where(
        and(
          eq(conversations.id, conversationId),
          eq(conversations.senderIdentityType, 'phone'),
          eq(conversations.senderIdentityKey, contact.phoneE164),
          isNull(conversations.contactId),
        ),
      );
  }

  async lockForInboxUpdate(tx: Transaction, conversationId: string | null) {
    if (!conversationId) return;
    await tx
      .select({ id: conversations.id })
      .from(conversations)
      .where(eq(conversations.id, conversationId))
      .for('no key update');
  }

  async backfill(db: Database) {
    const [{ total }] = await db
      .select({ total: count() })
      .from(messages)
      .where(isNotNull(messages.conversationId));
    const summary = { processed: 0, skipped: total, unresolved: 0 };

    for (;;) {
      const batch = await db
        .select({ id: messages.id })
        .from(messages)
        .where(isNull(messages.conversationId))
        .orderBy(asc(messages.receivedAt), asc(messages.id))
        .limit(100);
      if (!batch.length) return summary;

      for (const { id } of batch) {
        const outcome = await db.transaction(async (tx) => {
          const [message] = await tx
            .select({ ...associationFields, leadId: messages.leadId })
            .from(messages)
            .where(and(eq(messages.id, id), isNull(messages.conversationId)))
            .for('update');
          if (!message) return 'skipped';

          const identity = identityForMessage(message);
          // Acquire the contact lock before the conversation lock, as the live processor does.
          const [contact] =
            message.leadId && identity.senderIdentityType === 'phone'
              ? await tx
                  .select({
                    id: crmContacts.id,
                    phoneE164: crmContacts.phoneE164,
                  })
                  .from(crmLeads)
                  .innerJoin(
                    crmContacts,
                    eq(crmContacts.id, crmLeads.contactId),
                  )
                  .where(
                    and(
                      eq(crmLeads.id, message.leadId),
                      eq(crmContacts.phoneE164, identity.senderIdentityKey),
                    ),
                  )
                  .for('key share', { of: crmContacts })
              : [];

          const result = await this.associateMessage(tx, message);
          if (contact)
            await this.associateVerifiedContact(
              tx,
              result.conversationId,
              contact,
            );
          return result.senderIdentityType;
        });

        if (outcome === 'skipped') {
          summary.skipped++;
        } else {
          summary.processed++;
          if (outcome === 'unresolved') summary.unresolved++;
        }
      }
    }
  }
}

export { associationFields };
