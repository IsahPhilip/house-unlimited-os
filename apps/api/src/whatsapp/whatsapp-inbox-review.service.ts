import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { crmSchema, schema, whatsappSchema } from '@house-unlimited/database';
import { and, count, desc, eq, inArray, lte, sql } from 'drizzle-orm';

import type { StaffIdentity } from '../auth/access/access.guard.js';
import { CrmService } from '../crm/crm.service.js';
import { contactSchema, validate } from '../crm/crm.validation.js';
import { DatabaseService } from '../database/database.service.js';
import { WhatsAppConversationService } from './whatsapp-conversation.service.js';
import { verifiedSenderPhone } from './whatsapp-identity.js';
import type {
  ResolveReviewInput,
  ReviewQuery,
} from './whatsapp-inbox.validation.js';
import {
  linkWhatsAppMessage,
  whatsappLeadAttribution,
} from './whatsapp-lead-link.js';

const {
  whatsappConversations: conversations,
  whatsappInboundMessages: messages,
} = whatsappSchema;
const { crmContacts: contacts, crmLeads: leads } = crmSchema;
const { user } = schema;
type Transaction = Parameters<
  Parameters<DatabaseService['db']['transaction']>[0]
>[0];
type Message = typeof messages.$inferSelect;

const reviewFields = {
  id: messages.id,
  conversationId: messages.conversationId,
  messageType: messages.messageType,
  senderId: messages.senderId,
  senderIdentityType: messages.senderIdentityType,
  senderIdentityKey: messages.senderIdentityKey,
  senderName: messages.senderName,
  content: messages.textContent,
  hasMedia: sql<boolean>`${messages.mediaId} is not null`,
  reviewReason: messages.reviewReason,
  receivedAt: messages.receivedAt,
  wabaId: messages.wabaId,
  phoneNumberId: messages.phoneNumberId,
  conversation: {
    wabaId: conversations.wabaId,
    phoneNumberId: conversations.phoneNumberId,
    contactId: conversations.contactId,
    senderIdentityType: conversations.senderIdentityType,
    senderIdentityKey: conversations.senderIdentityKey,
  },
};

type ReviewRow = Pick<
  Message,
  | 'senderId'
  | 'senderIdentityType'
  | 'senderIdentityKey'
  | 'wabaId'
  | 'phoneNumberId'
  | 'conversationId'
> & {
  conversation: Pick<
    typeof conversations.$inferSelect,
    | 'wabaId'
    | 'phoneNumberId'
    | 'contactId'
    | 'senderIdentityType'
    | 'senderIdentityKey'
  > | null;
};

function compatiblePhone(row: ReviewRow) {
  const phone = verifiedSenderPhone(row);
  if (!row.conversationId) return phone;
  const conversation = row.conversation;
  return conversation?.wabaId === row.wabaId &&
    conversation.phoneNumberId === row.phoneNumberId &&
    conversation.senderIdentityType === 'phone' &&
    conversation.senderIdentityKey === phone
    ? phone
    : null;
}

@Injectable()
export class WhatsAppInboxReviewService {
  constructor(
    private readonly database: DatabaseService,
    private readonly crm: CrmService,
    private readonly conversations: WhatsAppConversationService,
  ) {}

  private async reviewPage(
    tx: Transaction,
    staff: StaffIdentity,
    query: ReviewQuery,
    id?: string,
  ) {
    const condition = and(
      eq(messages.processingStatus, 'needs_review'),
      query.reason ? eq(messages.reviewReason, query.reason) : undefined,
      id ? eq(messages.id, id) : undefined,
    );
    const rows = await tx
      .select(reviewFields)
      .from(messages)
      .leftJoin(conversations, eq(conversations.id, messages.conversationId))
      .where(condition)
      .orderBy(desc(messages.receivedAt), desc(messages.id))
      .limit(query.limit)
      .offset((query.page - 1) * query.limit);
    const [{ total }] = id
      ? [{ total: rows.length }]
      : await tx.select({ total: count() }).from(messages).where(condition);
    const phones = [
      ...new Set(
        rows
          .map(compatiblePhone)
          .filter((phone): phone is string => phone !== null),
      ),
    ];

    const ranked = tx.$with('ranked_lead_matches').as(
      tx
        .select({
          id: leads.id,
          status: leads.status,
          propertyInterest: leads.propertyInterest,
          source: leads.source,
          assignedTo: leads.assignedTo,
          assigneeName: user.name,
          phone: contacts.phoneE164,
          contactId: leads.contactId,
          rank: sql<number>`row_number() over (partition by ${contacts.phoneE164} order by ${leads.createdAt} desc, ${leads.id} desc)`.as(
            'rank',
          ),
        })
        .from(leads)
        .innerJoin(contacts, eq(contacts.id, leads.contactId))
        .leftJoin(user, eq(user.id, leads.assignedTo))
        .where(
          and(
            inArray(contacts.phoneE164, phones),
            this.crm.leadScope(staff, 'read'),
            this.crm.leadScope(staff, 'update'),
          ),
        ),
    );
    const candidates = phones.length
      ? await tx
          .with(ranked)
          .select()
          .from(ranked)
          .where(lte(ranked.rank, 10))
          .orderBy(ranked.rank)
      : [];
    const items = rows.map((row) => {
      const phone = compatiblePhone(row);
      return {
        id: row.id,
        conversationId: row.conversationId,
        senderIdentityType:
          row.senderIdentityType ?? (phone ? 'phone' : 'unresolved'),
        senderName: row.senderName,
        verifiedPhone: phone,
        messageType: row.messageType,
        content: row.content,
        media: row.hasMedia ? { type: row.messageType } : null,
        reviewReason: row.reviewReason,
        receivedAt: row.receivedAt,
        potentialLeads: candidates
          .filter(
            (lead) =>
              phone === lead.phone &&
              (!row.conversation?.contactId ||
                row.conversation.contactId === lead.contactId),
          )
          .map(
            ({
              id,
              status,
              propertyInterest,
              source,
              assignedTo,
              assigneeName,
            }) => ({
              id,
              status,
              propertyInterest,
              source,
              assignedTo: assignedTo
                ? { id: assignedTo, name: assigneeName }
                : null,
            }),
          ),
      };
    });
    return { items, total, page: query.page, limit: query.limit };
  }

  list(staff: StaffIdentity, query: ReviewQuery) {
    return this.database.db.transaction(
      (tx) => this.reviewPage(tx, staff, query),
      { isolationLevel: 'repeatable read', accessMode: 'read only' },
    );
  }

  async detail(staff: StaffIdentity, id: string) {
    return this.database.db.transaction(
      async (tx) => {
        const { items } = await this.reviewPage(
          tx,
          staff,
          { page: 1, limit: 1 },
          id,
        );
        if (!items[0])
          throw new NotFoundException('WhatsApp review message not found');
        return items[0];
      },
      { isolationLevel: 'repeatable read', accessMode: 'read only' },
    );
  }

  async resolve(staff: StaffIdentity, id: string, input: ResolveReviewInput) {
    if (
      input.action === 'create_lead' &&
      !staff.permissions.includes('leads:create')
    ) {
      throw new ForbiddenException('Lead creation requires CRM create access');
    }
    return this.database.db.transaction(async (tx) => {
      const [message] = await tx
        .select()
        .from(messages)
        .where(eq(messages.id, id))
        .for('update');
      if (!message)
        throw new NotFoundException('WhatsApp review message not found');
      if (message.processingStatus !== 'needs_review') {
        throw new ConflictException(
          'This message is no longer awaiting review',
        );
      }
      const phone = verifiedSenderPhone(message);
      if (!phone)
        throw new ConflictException(
          'A verified sender phone is required for CRM resolution',
        );
      if (input.action === 'create_lead' && message.leadId) {
        throw new ConflictException(
          'The message already has a lead association',
        );
      }

      // Match the processor's message → contact → conversation → lead lock order.
      const contact =
        input.action === 'create_lead'
          ? await this.crm.findOrCreateContact(
              tx,
              validate(contactSchema, {
                phone,
                fullName: message.senderName?.trim() || undefined,
              }),
              staff,
            )
          : (
              await tx
                .select()
                .from(contacts)
                .where(eq(contacts.phoneE164, phone))
                .for('update')
            )[0];
      if (!contact)
        throw new ConflictException(
          'No CRM contact matches the verified sender',
        );

      const conversationId =
        message.conversationId ??
        (await this.conversations.associateMessage(tx, message)).conversationId;
      const [conversation] = await tx
        .select()
        .from(conversations)
        .where(eq(conversations.id, conversationId))
        .for('update');
      if (
        !conversation ||
        compatiblePhone({ ...message, conversationId, conversation }) !==
          phone ||
        (conversation.contactId && conversation.contactId !== contact.id)
      ) {
        throw new ConflictException(
          'The conversation does not match the verified CRM contact',
        );
      }
      await this.conversations.associateVerifiedContact(
        tx,
        conversationId,
        contact,
      );

      const attribution = whatsappLeadAttribution(message);
      const lead =
        input.action === 'create_lead'
          ? await this.crm.createLeadForContact(
              tx,
              contact.id,
              {
                ...input.lead,
                source: attribution.source,
                channel: 'whatsapp',
              },
              staff.id,
              null,
            )
          : (
              await tx
                .select()
                .from(leads)
                .where(
                  and(
                    eq(leads.id, input.leadId),
                    this.crm.leadScope(staff, 'read'),
                    this.crm.leadScope(staff, 'update'),
                  ),
                )
                .for('update')
            )[0];
      if (!lead) throw new NotFoundException('Lead not found');
      if (
        lead.contactId !== contact.id ||
        (message.leadId && message.leadId !== lead.id)
      ) {
        throw new ConflictException(
          'The lead does not match the verified message contact or existing association',
        );
      }
      if (input.action === 'create_lead' && attribution.adSourceId) {
        await tx
          .update(leads)
          .set({ whatsappAdSourceId: attribution.adSourceId })
          .where(eq(leads.id, lead.id));
      }
      const reviewedAt = new Date();
      await linkWhatsAppMessage(tx, { ...message, conversationId }, lead, {
        action: input.action,
        note: input.note,
        reviewedAt,
        reviewedBy: staff.id,
      });
      return {
        message: {
          id: message.id,
          conversationId,
          leadId: lead.id,
          processingStatus: 'processed' as const,
          reviewedAt,
          reviewedBy: staff.id,
          originalReviewReason: message.reviewReason,
        },
        lead: {
          id: lead.id,
          status: lead.status,
          propertyInterest: lead.propertyInterest,
          assignedTo: lead.assignedTo,
        },
      };
    });
  }
}
