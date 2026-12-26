import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { crmSchema, schema, whatsappSchema } from '@house-unlimited/database';
import {
  and,
  desc,
  eq,
  exists,
  inArray,
  isNotNull,
  isNull,
  ne,
  or,
  sql,
} from 'drizzle-orm';

import type { StaffIdentity } from '../auth/access/access.guard.js';
import {
  getEffectivePermissions,
  parseRoles,
} from '../auth/access/permissions.js';
import { CrmService } from '../crm/crm.service.js';
import type { DatabaseService } from '../database/database.service.js';
import { normalizeWhatsAppPhone } from './whatsapp-identity.js';
import { testRecipients } from './whatsapp-outbound.config.js';
import type { OutboundMode } from './whatsapp-outbound.config.js';

const {
  whatsappConversations: conversations,
  whatsappInboundMessages: inbound,
  whatsappPreferenceEvents: preferences,
} = whatsappSchema;
const { crmLeads: leads, crmContacts: contacts } = crmSchema;
const { user } = schema;

export type OutboundTransaction = Parameters<
  Parameters<DatabaseService['db']['transaction']>[0]
>[0];
export const preferenceReviewReason = 'whatsapp_preference_review';
export const customerOptOutReason = 'whatsapp_customer_opt_out';
export const customerServicePurpose = 'customer_service';
const customerMessageTypes = [
  'text',
  'image',
  'video',
  'audio',
  'document',
  'sticker',
  'button',
  'interactive',
];
const windowMs = 24 * 60 * 60 * 1000;

export type EligibilityReason =
  | 'outbound_disabled'
  | 'sending_scope_changed'
  | 'unverified_recipient'
  | 'test_recipient_not_allowed'
  | 'customer_opted_out'
  | 'preference_review'
  | 'lead_ineligible'
  | 'service_window_closed'
  | 'automation_disabled'
  | 'automation_paused';

type ReplyScope = {
  conversation: typeof conversations.$inferSelect;
  leadId: string;
  contactId: string;
  contactPhone: string | null;
  leadStatus: typeof leads.$inferSelect.status;
};

@Injectable()
export class WhatsAppOutboundEligibility {
  constructor(
    private readonly config: ConfigService,
    private readonly crm: CrmService,
  ) {}

  get mode() {
    return this.config.get<OutboundMode>('WHATSAPP_OUTBOUND_MODE', 'mock');
  }

  get enabled() {
    return this.config.get('WHATSAPP_OUTBOUND_ENABLED') === 'true';
  }

  async staffForDispatch(
    tx: OutboundTransaction,
    id: string,
  ): Promise<StaffIdentity | null> {
    const [staff] = await tx
      .select({
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role,
        banned: user.banned,
      })
      .from(user)
      .where(eq(user.id, id));
    if (!staff || staff.banned) return null;
    const roles = parseRoles(staff.role);
    if (!roles.length) return null;
    return {
      id: staff.id,
      email: staff.email,
      name: staff.name,
      roles,
      permissions: getEffectivePermissions(roles),
    };
  }

  async authorizedScope(
    tx: OutboundTransaction,
    staff: StaffIdentity,
    id: string,
    leadId: string,
    write: boolean,
    lock = false,
  ) {
    const query = tx
      .select({
        conversation: conversations,
        leadId: leads.id,
        contactId: leads.contactId,
        contactPhone: contacts.phoneE164,
        leadStatus: leads.status,
      })
      .from(conversations)
      .innerJoin(
        leads,
        and(
          eq(leads.id, leadId),
          this.crm.leadScope(staff, 'read'),
          write ? this.crm.leadScope(staff, 'update') : undefined,
        ),
      )
      .innerJoin(contacts, eq(contacts.id, leads.contactId))
      .where(
        and(
          eq(conversations.id, id),
          exists(
            tx
              .select({ id: inbound.id })
              .from(inbound)
              .where(
                and(
                  eq(inbound.conversationId, conversations.id),
                  eq(inbound.leadId, leads.id),
                  ne(inbound.processingStatus, 'dismissed'),
                  staff.permissions.includes('whatsapp:review')
                    ? undefined
                    : ne(inbound.processingStatus, 'needs_review'),
                ),
              ),
          ),
        ),
      );
    return (
      await (lock ? query.for('no key update', { of: conversations }) : query)
    )[0];
  }

  async evaluate(
    tx: OutboundTransaction,
    staff: StaffIdentity,
    scope: ReplyScope,
    origin: 'manual' | 'automation' = 'manual',
  ) {
    const { conversation, contactId, contactPhone, leadStatus } = scope;
    const mode = this.mode;
    const blocked = (
      reason: EligibilityReason,
      windowExpiresAt: Date | null = null,
    ) => ({ eligible: false as const, reason, mode, windowExpiresAt });
    if (!this.enabled) return blocked('outbound_disabled');
    if (
      conversation.wabaId !== this.config.get('WHATSAPP_WABA_ID') ||
      conversation.phoneNumberId !==
        this.config.get('WHATSAPP_PHONE_NUMBER_ID') ||
      (mode === 'test' &&
        conversation.phoneNumberId !==
          this.config.get('WHATSAPP_TEST_PHONE_NUMBER_ID'))
    )
      return blocked('sending_scope_changed');
    if (origin === 'automation') {
      if (this.config.get('WHATSAPP_AUTOMATION_ENABLED') !== 'true')
        return blocked('automation_disabled');
      if (conversation.automationState !== 'active')
        return blocked('automation_paused');
    }
    if (leadStatus === 'lost' || leadStatus === 'unqualified')
      return blocked('lead_ineligible');

    const phone = conversation.senderIdentityKey;
    if (
      conversation.senderIdentityType !== 'phone' ||
      phone !== normalizeWhatsAppPhone(phone) ||
      phone !== contactPhone ||
      (conversation.contactId && conversation.contactId !== contactId)
    )
      return blocked('unverified_recipient');
    if (
      mode === 'test' &&
      !testRecipients(this.config.get('WHATSAPP_TEST_RECIPIENTS')).includes(
        phone,
      )
    )
      return blocked('test_recipient_not_allowed');

    // A signed phone message can also carry a BSUID. Use that association only
    // to carry an opt-out forward, never to address an outbound message.
    const related = tx
      .select({ id: conversations.id })
      .from(conversations)
      .where(
        and(
          eq(conversations.wabaId, conversation.wabaId),
          eq(conversations.phoneNumberId, conversation.phoneNumberId),
          or(
            eq(conversations.id, conversation.id),
            eq(conversations.contactId, contactId),
            and(
              eq(conversations.senderIdentityType, 'bsuid'),
              exists(
                tx
                  .select({ id: inbound.id })
                  .from(inbound)
                  .where(
                    and(
                      eq(inbound.conversationId, conversation.id),
                      eq(inbound.senderIdentityType, 'phone'),
                      eq(inbound.senderIdentityKey, phone),
                      or(
                        eq(
                          inbound.senderBsuid,
                          conversations.senderIdentityKey,
                        ),
                        eq(
                          inbound.senderParentBsuid,
                          conversations.senderIdentityKey,
                        ),
                      ),
                    ),
                  ),
              ),
            ),
          ),
        ),
      );
    const [preference] = await tx
      .select({ id: preferences.id })
      .from(preferences)
      .where(
        and(
          inArray(preferences.conversationId, related),
          eq(preferences.action, 'opt_out'),
          inArray(preferences.purpose, [
            'all_whatsapp',
            customerServicePurpose,
          ]),
        ),
      )
      .limit(1);
    if (preference) return blocked('customer_opted_out');
    const [pendingReview] = await tx
      .select({ id: inbound.id })
      .from(inbound)
      .where(
        and(
          inArray(inbound.conversationId, related),
          eq(inbound.processingStatus, 'needs_review'),
          eq(inbound.reviewReason, preferenceReviewReason),
        ),
      )
      .limit(1);
    if (pendingReview) return blocked('preference_review');

    // Use verified customer activity that this employee may see on this number.
    const [latest] = await tx
      .select({
        timestamp:
          sql<Date>`least(${inbound.providerTimestamp}, ${inbound.receivedAt})`.mapWith(
            inbound.receivedAt,
          ),
      })
      .from(inbound)
      .leftJoin(leads, eq(leads.id, inbound.leadId))
      .where(
        and(
          eq(inbound.conversationId, conversation.id),
          eq(inbound.wabaId, conversation.wabaId),
          eq(inbound.phoneNumberId, conversation.phoneNumberId),
          eq(inbound.senderIdentityType, 'phone'),
          eq(inbound.senderIdentityKey, phone),
          ne(inbound.processingStatus, 'dismissed'),
          staff.permissions.includes('whatsapp:review')
            ? or(this.crm.leadScope(staff, 'read'), isNull(inbound.leadId))
            : and(
                isNotNull(leads.id),
                this.crm.leadScope(staff, 'read'),
                ne(inbound.processingStatus, 'needs_review'),
              ),
          inArray(inbound.messageType, customerMessageTypes),
          sql`(${inbound.textContent} is not null or ${inbound.mediaId} is not null)`,
          sql`${inbound.providerTimestamp} <= clock_timestamp()
          and ${inbound.providerTimestamp} <= ${inbound.receivedAt} + interval '2 minutes'`,
        ),
      )
      .orderBy(desc(inbound.providerTimestamp), desc(inbound.receivedAt))
      .limit(1);
    const windowExpiresAt = latest
      ? new Date(latest.timestamp.getTime() + windowMs)
      : null;
    if (!windowExpiresAt || windowExpiresAt.getTime() <= Date.now())
      return blocked('service_window_closed', windowExpiresAt);
    return { eligible: true as const, reason: null, mode, windowExpiresAt };
  }
}
