import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { whatsappSchema } from '@house-unlimited/database';
import { and, asc, eq, inArray, sql } from 'drizzle-orm';

import type { StaffIdentity } from '../auth/access/access.guard.js';
import { DatabaseService } from '../database/database.service.js';
import {
  WhatsAppOutboundEligibility,
  customerOptOutReason,
  preferenceReviewReason,
} from './whatsapp-outbound-eligibility.service.js';
import type { OutboundTransaction } from './whatsapp-outbound-eligibility.service.js';

const {
  whatsappOutboundMessages: outbox,
  whatsappConversations: conversations,
  whatsappInboundMessages: inbound,
  whatsappPreferenceEvents: preferences,
} = whatsappSchema;
type Outbound = typeof outbox.$inferSelect;
type AutomationState = 'paused' | 'human_handover';

const optOutTerms = new Set([
  'stop',
  'stop all',
  'unsubscribe',
  'opt out',
  'please unsubscribe me',
  'stop contacting me',
  'stop messaging me',
  'please stop messaging me',
  'do not contact me',
  "don't contact me",
  'no more whatsapp messages',
]);

export function classifyPreferenceRequest(content: string | null) {
  const request = content
    ?.toLowerCase()
    .trim()
    .replace(/[.!?]+$/, '')
    .replace(/\s+/g, ' ');
  if (!request) return null;
  if (optOutTerms.has(request)) return 'opt_out';
  if (
    /\b(?:unsubscribe|opt[ -]out|stop (?:sending|texting|contacting|messaging)|(?:no more|do not send).*messages)\b/.test(
      request,
    )
  )
    return 'review';
  return null;
}

function acknowledgement(row: Outbound) {
  return { id: row.id, status: row.status, mode: row.mode };
}

@Injectable()
export class WhatsAppOutboundService {
  constructor(
    private readonly database: DatabaseService,
    private readonly eligibility: WhatsAppOutboundEligibility,
  ) {}

  async eligibilityFor(
    staff: StaffIdentity,
    conversationId: string,
    leadId: string,
  ) {
    return this.database.db.transaction(
      async (tx) => {
        const scope = await this.eligibility.authorizedScope(
          tx,
          staff,
          conversationId,
          leadId,
          true,
        );
        if (!scope) throw new NotFoundException('Conversation lead not found');
        return this.eligibility.evaluate(tx, staff, scope);
      },
      { isolationLevel: 'repeatable read', accessMode: 'read only' },
    );
  }

  async queue(
    staff: StaffIdentity,
    conversationId: string,
    {
      leadId,
      text,
      idempotencyKey,
    }: { leadId: string; text: string; idempotencyKey: string },
  ) {
    return this.database.db.transaction(async (tx) => {
      // Serialize equivalent pending replies within this conversation.
      const scope = await this.eligibility.authorizedScope(
        tx,
        staff,
        conversationId,
        leadId,
        true,
        true,
      );
      if (!scope) throw new NotFoundException('Conversation lead not found');
      const { conversation, contactId } = scope;
      const sameRequest = (row: Outbound) =>
        row.sentBy === staff.id &&
        row.conversationId === conversation.id &&
        row.leadId === leadId &&
        row.recipientIdentity === conversation.senderIdentityKey &&
        row.recipientIdentityType === conversation.senderIdentityType &&
        row.wabaId === conversation.wabaId &&
        row.phoneNumberId === conversation.phoneNumberId &&
        row.content === text &&
        row.origin === 'manual';
      const replay = (row: Outbound) => {
        if (!sameRequest(row))
          throw new ConflictException('This idempotency key was already used');
        return acknowledgement(row);
      };
      const [previous] = await tx
        .select()
        .from(outbox)
        .where(eq(outbox.idempotencyKey, idempotencyKey));
      if (previous) return replay(previous);

      const allowed = await this.eligibility.evaluate(tx, staff, scope);
      if (!allowed.eligible)
        throw new ConflictException({
          message: 'This reply is currently unavailable',
          reason: allowed.reason,
        });
      const [pending] = await tx
        .select({ id: outbox.id })
        .from(outbox)
        .where(
          and(
            eq(outbox.conversationId, conversation.id),
            eq(outbox.leadId, leadId),
            eq(outbox.content, text),
            inArray(outbox.status, ['queued', 'sending', 'unknown_delivery']),
            sql`${outbox.createdAt} > clock_timestamp() - interval '24 hours'`,
          ),
        )
        .limit(1);
      if (pending)
        throw new ConflictException({
          message: 'An identical reply is pending or has uncertain delivery',
          reason: 'delivery_conflict',
        });

      const [row] = await tx
        .insert(outbox)
        .values({
          conversationId: conversation.id,
          leadId,
          contactId,
          sentBy: staff.id,
          wabaId: conversation.wabaId,
          phoneNumberId: conversation.phoneNumberId,
          recipientIdentity: conversation.senderIdentityKey,
          recipientIdentityType: 'phone',
          content: text,
          origin: 'manual',
          mode: allowed.mode,
          idempotencyKey,
        })
        .onConflictDoNothing({ target: outbox.idempotencyKey })
        .returning();
      if (row) return acknowledgement(row);
      const [winner] = await tx
        .select()
        .from(outbox)
        .where(eq(outbox.idempotencyKey, idempotencyKey));
      return replay(winner);
    });
  }

  async status(staff: StaffIdentity, id: string) {
    return this.database.db.transaction(
      async (tx) => {
        const [row] = await tx.select().from(outbox).where(eq(outbox.id, id));
        if (
          !row ||
          !(await this.eligibility.authorizedScope(
            tx,
            staff,
            row.conversationId,
            row.leadId,
            false,
          ))
        )
          throw new NotFoundException('Outbound message not found');
        return {
          ...acknowledgement(row),
          conversationId: row.conversationId,
          leadId: row.leadId,
          origin: row.origin,
          attemptCount: row.attemptCount,
          createdAt: row.createdAt,
          updatedAt: row.updatedAt,
          acceptedAt: row.acceptedAt,
          sentAt: row.sentAt,
          deliveredAt: row.deliveredAt,
          readAt: row.readAt,
          failedAt: row.failedAt,
          errorCode: row.errorCode,
          errorDescription: row.errorDescription,
        };
      },
      { isolationLevel: 'repeatable read', accessMode: 'read only' },
    );
  }

  async recordInboundPreference(
    tx: OutboundTransaction,
    conversationId: string,
    messageId: string,
    identityType: string,
    content: string | null,
  ) {
    const request = classifyPreferenceRequest(content);
    if (!request) return;
    const verified = identityType === 'phone' || identityType === 'bsuid';
    const optOut = request === 'opt_out' && verified;
    await tx
      .update(inbound)
      .set({
        processingStatus: 'needs_review',
        reviewReason: optOut ? customerOptOutReason : preferenceReviewReason,
      })
      .where(eq(inbound.id, messageId));
    if (optOut) {
      await tx
        .insert(preferences)
        .values({
          conversationId,
          inboundMessageId: messageId,
          action: 'opt_out',
          source: 'inbound',
          purpose: 'all_whatsapp',
        })
        .onConflictDoNothing({ target: preferences.inboundMessageId });
    }
  }

  async optOut(staff: StaffIdentity, conversationId: string, leadId: string) {
    return this.database.db.transaction(async (tx) => {
      const scope = await this.eligibility.authorizedScope(
        tx,
        staff,
        conversationId,
        leadId,
        true,
        true,
      );
      if (!scope) throw new NotFoundException('Conversation lead not found');
      const condition = and(
        eq(preferences.conversationId, scope.conversation.id),
        eq(preferences.action, 'opt_out'),
        eq(preferences.purpose, 'all_whatsapp'),
      );
      const [existing] = await tx
        .select({ occurredAt: preferences.occurredAt })
        .from(preferences)
        .where(condition)
        .orderBy(asc(preferences.occurredAt))
        .limit(1);
      if (existing) return { optedOut: true, optedOutAt: existing.occurredAt };
      const [event] = await tx
        .insert(preferences)
        .values({
          conversationId: scope.conversation.id,
          contactId: scope.contactId,
          staffUserId: staff.id,
          action: 'opt_out',
          source: 'staff',
          purpose: 'all_whatsapp',
        })
        .returning({ occurredAt: preferences.occurredAt });
      return { optedOut: true, optedOutAt: event.occurredAt };
    });
  }

  async setAutomationState(
    staff: StaffIdentity,
    conversationId: string,
    leadId: string,
    state: AutomationState,
    reason: string,
  ) {
    return this.database.db.transaction(async (tx) => {
      if (
        !(await this.eligibility.authorizedScope(
          tx,
          staff,
          conversationId,
          leadId,
          true,
        ))
      )
        throw new NotFoundException('Conversation lead not found');
      const [changed] = await tx
        .update(conversations)
        .set({
          automationState: state,
          automationChangedAt: new Date(),
          automationChangedBy: staff.id,
          automationReason: reason,
        })
        .where(eq(conversations.id, conversationId))
        .returning({
          state: conversations.automationState,
          changedAt: conversations.automationChangedAt,
        });
      return changed;
    });
  }

  async automationState(staff: StaffIdentity, conversationId: string, leadId: string) {
    return this.database.db.transaction(async (tx) => {
      const scope = await this.eligibility.authorizedScope(tx, staff, conversationId, leadId, true);
      if (!scope) throw new NotFoundException('Conversation lead not found');
      const { automationState, automationChangedAt, automationReason } = scope.conversation;
      return { state: automationState, changedAt: automationChangedAt, reason: automationReason };
    }, { isolationLevel: 'repeatable read', accessMode: 'read only' });
  }
}
