import {
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  crmSchema,
  schema,
  staffSettingsSchema,
  whatsappSchema,
} from '@house-unlimited/database';
import {
  and,
  asc,
  count,
  desc,
  eq,
  exists,
  ilike,
  inArray,
  isNotNull,
  isNull,
  ne,
  or,
  sql,
} from 'drizzle-orm';
import type { SQLWrapper } from 'drizzle-orm';

import type { StaffIdentity } from '../auth/access/access.guard.js';
import { CrmService } from '../crm/crm.service.js';
import type { Pagination } from '../crm/crm.validation.js';
import { DatabaseService } from '../database/database.service.js';
import {
  decodeMessageCursor,
  decodeSyncCursor,
  encodeMessageCursor,
} from './whatsapp-inbox.validation.js';
import type {
  ConversationQuery,
  InboxNoteInput,
  MessageQuery,
  MessageSyncQuery,
  UnreadQuery,
} from './whatsapp-inbox.validation.js';

const {
  crmContacts: contacts,
  crmLeads: leads,
  crmLeadActivities: activities,
} = crmSchema;
const {
  whatsappInboundMessages: messages,
  whatsappMessageReads: reads,
  whatsappOutboundMessages: outbound,
} = whatsappSchema;
type Outbound = typeof outbound.$inferSelect;
type ProcessingStatus = typeof messages.$inferSelect.processingStatus;
const { user } = schema;

type Transaction = Parameters<
  Parameters<DatabaseService['db']['transaction']>[0]
>[0];

const readSnapshot = {
  isolationLevel: 'repeatable read',
  accessMode: 'read only',
} as const;

// Keep the precision PostgreSQL uses for ordering when sending cursor keys.
function preciseTime(column: SQLWrapper) {
  return sql<string>`to_char(${column} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`;
}

@Injectable()
export class WhatsAppInboxService {
  constructor(
    private readonly database: DatabaseService,
    private readonly crm: CrmService,
  ) {}

  private canReview(staff: StaffIdentity) {
    return staff.permissions.includes('whatsapp:review');
  }

  private messageScope(staff: StaffIdentity, conversationId?: string) {
    const leadScope = and(
      isNotNull(leads.id),
      this.crm.leadScope(staff, 'read'),
    );
    return and(
      conversationId
        ? eq(messages.conversationId, conversationId)
        : isNotNull(messages.conversationId),
      ne(messages.processingStatus, 'dismissed'),
      this.canReview(staff)
        ? or(leadScope, isNull(messages.leadId))
        : and(leadScope, ne(messages.processingStatus, 'needs_review')),
    );
  }

  private visibleMessages(
    tx: Transaction,
    staff: StaffIdentity,
    conversationId?: string,
  ) {
    return tx.$with('visible_messages').as(
      tx
        .select({
          id: messages.id,
          conversationId: messages.conversationId,
          leadId: messages.leadId,
          senderName: messages.senderName,
          senderUsername: messages.senderUsername,
          senderIdentityType: messages.senderIdentityType,
          verifiedPhone: sql<
            string | null
          >`case when ${messages.senderIdentityType} = 'phone'
        then ${messages.senderIdentityKey} end`.as('verified_phone'),
          messageType: messages.messageType,
          textContent: messages.textContent,
          hasMedia: sql<boolean>`${messages.mediaId} is not null`.as(
            'has_media',
          ),
          providerTimestamp: messages.providerTimestamp,
          receivedAt: messages.receivedAt,
          inboxChangedAt: messages.inboxChangedAt,
          processingStatus: messages.processingStatus,
          readAt: reads.readAt,
          leadStatus: leads.status,
          assignedTo: leads.assignedTo,
          propertyInterest: leads.propertyInterest,
          contactName: contacts.fullName,
        })
        .from(messages)
        .leftJoin(leads, eq(leads.id, messages.leadId))
        .leftJoin(contacts, eq(contacts.id, leads.contactId))
        .leftJoin(
          reads,
          and(
            eq(reads.inboundMessageId, messages.id),
            eq(reads.staffUserId, staff.id),
          ),
        )
        .where(this.messageScope(staff, conversationId)),
    );
  }

  private async conversationPage(
    tx: Transaction,
    staff: StaffIdentity,
    query: ConversationQuery,
    id?: string,
  ) {
    const visible = this.visibleMessages(tx, staff, id);
    const search = query.q
      ? `%${query.q.replace(/[\\%_]/g, '\\$&')}%`
      : undefined;
    const messageFilter = and(
      search
        ? or(
            ilike(visible.senderName, search),
            ilike(visible.senderUsername, search),
            ilike(visible.verifiedPhone, search),
            ilike(visible.contactName, search),
            ilike(visible.propertyInterest, search),
            ilike(visible.textContent, search),
          )
        : undefined,
      query.leadStatus ? eq(visible.leadStatus, query.leadStatus) : undefined,
      query.assignedToMe ? eq(visible.assignedTo, staff.id) : undefined,
      query.assignedTo ? eq(visible.assignedTo, query.assignedTo) : undefined,
      query.unassigned ? isNull(visible.assignedTo) : undefined,
    );
    const review = sql<boolean>`bool_or(${visible.processingStatus} = 'needs_review')`;
    const unread =
      sql<number>`count(*) filter (where ${visible.readAt} is null)`.mapWith(
        Number,
      );
    const summary = tx.$with('conversation_summary').as(
      tx
        .select({
          conversationId: visible.conversationId,
          latestMessageAt: sql<Date>`max(${visible.providerTimestamp})`
            .mapWith(messages.providerTimestamp)
            .as('latest_message_at'),
          unreadCount: unread.as('unread_count'),
          needsReview: review.as('needs_review'),
        })
        .from(visible)
        .groupBy(visible.conversationId)
        .having(
          and(
            messageFilter ? sql`bool_or(${messageFilter})` : undefined,
            query.unreadOnly ? sql`${unread} > 0` : undefined,
            query.needsReview !== undefined
              ? eq(review, query.needsReview)
              : undefined,
          ),
        ),
    );
    const page = tx.$with('conversation_page').as(
      tx
        .select()
        .from(summary)
        .orderBy(desc(summary.latestMessageAt), desc(summary.conversationId))
        .limit(query.limit)
        .offset((query.page - 1) * query.limit),
    );
    const latest = tx.$with('latest_visible_message').as(
      tx
        .selectDistinctOn([visible.conversationId], {
          conversationId: visible.conversationId,
          customerDisplayName: sql<
            string | null
          >`coalesce(${visible.senderName}, ${visible.contactName})`.as(
            'customer_display_name',
          ),
          verifiedPhone: visible.verifiedPhone,
          senderIdentityType: visible.senderIdentityType,
          senderUsername: visible.senderUsername,
          latestMessagePreview:
            sql<string>`left(coalesce(nullif(btrim(${visible.textContent}), ''),
        '[' || ${visible.messageType} || ' message]'), 160)`.as(
              'latest_message_preview',
            ),
        })
        .from(visible)
        .innerJoin(page, eq(page.conversationId, visible.conversationId))
        .orderBy(
          visible.conversationId,
          desc(visible.providerTimestamp),
          desc(visible.receivedAt),
          desc(visible.id),
        ),
    );
    const rows = await tx
      .with(visible, summary, page, latest)
      .select({
        id: page.conversationId,
        customerDisplayName: latest.customerDisplayName,
        verifiedPhone: latest.verifiedPhone,
        senderIdentityType: latest.senderIdentityType,
        senderUsername: latest.senderUsername,
        latestMessagePreview: latest.latestMessagePreview,
        latestMessageAt: page.latestMessageAt,
        unreadCount: page.unreadCount,
        needsReview: page.needsReview,
      })
      .from(page)
      .innerJoin(latest, eq(latest.conversationId, page.conversationId))
      .orderBy(desc(page.latestMessageAt), desc(page.conversationId));
    const [{ total }] = id
      ? [{ total: rows.length }]
      : await tx
          .with(visible, summary)
          .select({ total: count() })
          .from(summary);
    if (!rows.length)
      return { items: [], total, page: query.page, limit: query.limit };

    const memberships = await tx
      .with(visible)
      .selectDistinctOn([visible.conversationId, leads.id], {
        conversationId: visible.conversationId,
        id: leads.id,
        status: leads.status,
        source: leads.source,
        propertyInterest: leads.propertyInterest,
        contact: {
          id: contacts.id,
          name: contacts.fullName,
          phone: contacts.phoneE164,
        },
        assignedTo: leads.assignedTo,
        assigneeName: user.name,
      })
      .from(visible)
      .innerJoin(leads, eq(leads.id, visible.leadId))
      .innerJoin(contacts, eq(contacts.id, leads.contactId))
      .leftJoin(user, eq(user.id, leads.assignedTo))
      .where(
        inArray(
          visible.conversationId,
          rows.map((row) => row.id!),
        ),
      )
      .orderBy(visible.conversationId, leads.id);
    const byConversation = new Map<string | null, typeof memberships>();
    for (const membership of memberships) {
      const linked = byConversation.get(membership.conversationId) ?? [];
      linked.push(membership);
      byConversation.set(membership.conversationId, linked);
    }

    const items = rows.map(({ needsReview, senderUsername, ...row }) => {
      const linked = byConversation.get(row.id) ?? [];
      const contact = linked[0]?.contact;
      return {
        ...row,
        id: row.id!,
        ...(this.canReview(staff) ? { needsReview } : {}),
        ...(id
          ? {
              senderUsername,
              contact:
                contact &&
                linked.every((lead) => lead.contact.id === contact.id)
                  ? {
                      id: contact.id,
                      name: contact.name,
                      verifiedPhone:
                        contact.phone === row.verifiedPhone
                          ? row.verifiedPhone
                          : null,
                    }
                  : null,
            }
          : {}),
        leads: linked.map(
          ({
            id,
            status,
            source,
            propertyInterest,
            assignedTo,
            assigneeName,
          }) => ({
            id,
            status,
            source,
            propertyInterest,
            assignedTo: assignedTo
              ? { id: assignedTo, name: assigneeName }
              : null,
          }),
        ),
      };
    });
    return { items, total, page: query.page, limit: query.limit };
  }

  listConversations(staff: StaffIdentity, query: ConversationQuery) {
    if (
      (query.unassigned || query.needsReview !== undefined) &&
      !this.canReview(staff)
    ) {
      throw new ForbiddenException(
        'Review and unassigned filters require WhatsApp review access',
      );
    }
    if (query.assignedTo && !staff.permissions.includes('leads:read:all')) {
      throw new ForbiddenException(
        'Filtering by staff member requires access to all leads',
      );
    }
    return this.database.db.transaction(
      (tx) => this.conversationPage(tx, staff, query),
      readSnapshot,
    );
  }

  async getConversation(staff: StaffIdentity, id: string) {
    return this.database.db.transaction(async (tx) => {
      const { items } = await this.conversationPage(
        tx,
        staff,
        { page: 1, limit: 1 },
        id,
      );
      if (!items[0]) throw new NotFoundException('Conversation not found');
      return items[0];
    }, readSnapshot);
  }

  private async requireConversation(
    tx: Transaction,
    staff: StaffIdentity,
    id: string,
  ) {
    const [visible] = await tx
      .select({ id: messages.id })
      .from(messages)
      .leftJoin(leads, eq(leads.id, messages.leadId))
      .where(this.messageScope(staff, id))
      .limit(1);
    if (!visible) throw new NotFoundException('Conversation not found');
  }

  private visibleHistory(tx: Transaction, staff: StaffIdentity, id: string) {
    const inbound = this.visibleMessages(tx, staff, id);
    return tx.$with('visible_history').as(
      tx
        .with(inbound)
        .select({
          id: inbound.id,
          messageType: inbound.messageType,
          textContent: inbound.textContent,
          receivedAt: inbound.receivedAt,
          providerTimestamp: inbound.providerTimestamp,
          inboxChangedAt: inbound.inboxChangedAt,
          leadId: inbound.leadId,
          readAt: inbound.readAt,
          hasMedia: inbound.hasMedia,
          processingStatus:
            sql<ProcessingStatus | null>`${inbound.processingStatus}`.as(
              'processing_status',
            ),
          direction: sql<'inbound' | 'outbound'>`'inbound'::text`.as(
            'direction',
          ),
          deliveryStatus: sql<
            Outbound['status'] | null
          >`null::whatsapp_outbound_status`.as('delivery_status'),
          origin: sql<
            Outbound['origin'] | null
          >`null::whatsapp_outbound_origin`.as('origin'),
          mode: sql<Outbound['mode'] | null>`null::whatsapp_outbound_mode`.as(
            'mode',
          ),
        })
        .from(inbound)
        .unionAll(
          tx
            .select({
              id: outbound.id,
              messageType: outbound.messageType,
              textContent: outbound.content,
              receivedAt: outbound.createdAt,
              providerTimestamp: outbound.createdAt,
              inboxChangedAt: outbound.inboxChangedAt,
              leadId: outbound.leadId,
              readAt: sql<Date | null>`null::timestamptz`,
              hasMedia: sql<boolean>`false`,
              processingStatus: sql<ProcessingStatus | null>`null::whatsapp_processing_status`,
              direction: sql<'inbound' | 'outbound'>`'outbound'::text`,
              deliveryStatus: outbound.status,
              origin: outbound.origin,
              mode: outbound.mode,
            })
            .from(outbound)
            .innerJoin(
              leads,
              and(
                eq(outbound.leadId, leads.id),
                this.crm.leadScope(staff, 'read'),
              ),
            )
            .where(
              and(
                eq(outbound.conversationId, id),
                exists(
                  tx
                    .select({ id: messages.id })
                    .from(messages)
                    .where(
                      and(
                        eq(messages.leadId, outbound.leadId),
                        this.messageScope(staff, id),
                      ),
                    ),
                ),
              ),
            ),
        ),
    );
  }

  async listMessages(staff: StaffIdentity, id: string, query: MessageQuery) {
    const cursor = query.cursor
      ? decodeMessageCursor(query.cursor, id)
      : undefined;
    return this.database.db.transaction(async (tx) => {
      await this.requireConversation(tx, staff, id);
      const visible = this.visibleHistory(tx, staff, id);
      const rows = await tx
        .with(visible)
        .select(this.historyFields(visible))
        .from(visible)
        .where(
          cursor
            ? sql`(${visible.providerTimestamp}, ${visible.receivedAt}, ${visible.id}) <
            (${cursor.providerTimestamp}::timestamptz, ${cursor.receivedAt}::timestamptz, ${cursor.id}::uuid)`
            : undefined,
        )
        .orderBy(
          desc(visible.providerTimestamp),
          desc(visible.receivedAt),
          desc(visible.id),
        )
        .limit(query.limit + 1);
      const page = rows.slice(0, query.limit);
      const oldest = page.at(-1);
      const nextCursor =
        rows.length > query.limit && oldest
          ? encodeMessageCursor({
              conversationId: id.toLowerCase(),
              id: oldest.id,
              providerTimestamp: oldest.cursorProvider,
              receivedAt: oldest.cursorReceived,
            })
          : null;
      const [latestChange] = cursor
        ? []
        : await tx
            .with(visible)
            .select({
              id: visible.id,
              changedAt: preciseTime(visible.inboxChangedAt),
            })
            .from(visible)
            .where(isNotNull(visible.inboxChangedAt))
            .orderBy(desc(visible.inboxChangedAt), desc(visible.id))
            .limit(1);
      return {
        items: page.reverse().map((row) => this.historyItem(staff, row)),
        nextCursor,
        ...(cursor ? {} : { syncCursor: this.syncCursor(id, latestChange) }),
      };
    }, readSnapshot);
  }

  private historyFields(
    visible: ReturnType<WhatsAppInboxService['visibleHistory']>,
  ) {
    return {
      id: visible.id,
      messageType: visible.messageType,
      content: visible.textContent,
      receivedAt: visible.receivedAt,
      providerTimestamp: visible.providerTimestamp,
      cursorReceived: preciseTime(visible.receivedAt),
      cursorProvider: preciseTime(visible.providerTimestamp),
      leadId: visible.leadId,
      readAt: visible.readAt,
      hasMedia: visible.hasMedia,
      processingStatus: visible.processingStatus,
      direction: visible.direction,
      deliveryStatus: visible.deliveryStatus,
      origin: visible.origin,
      mode: visible.mode,
    };
  }

  private historyItem(
    staff: StaffIdentity,
    {
      hasMedia,
      processingStatus,
      deliveryStatus,
      origin,
      mode,
      ...row
    }: {
      id: string;
      messageType: string;
      content: string | null;
      receivedAt: Date;
      providerTimestamp: Date;
      cursorReceived: string;
      cursorProvider: string;
      leadId: string | null;
      readAt: Date | null;
      hasMedia: boolean;
      processingStatus: ProcessingStatus | null;
      direction: 'inbound' | 'outbound';
      deliveryStatus: Outbound['status'] | null;
      origin: Outbound['origin'] | null;
      mode: Outbound['mode'] | null;
    },
  ) {
    return {
      ...row,
      read: row.direction === 'outbound' || row.readAt !== null,
      media: hasMedia ? { type: row.messageType } : null,
      ...(this.canReview(staff) && processingStatus
        ? { processingStatus }
        : {}),
      ...(row.direction === 'outbound' ? { deliveryStatus, origin, mode } : {}),
    };
  }

  private syncCursor(id: string, change?: { id: string; changedAt: string }) {
    return change
      ? encodeMessageCursor({
          conversationId: id.toLowerCase(),
          ...change,
        })
      : null;
  }

  async syncMessages(
    staff: StaffIdentity,
    id: string,
    query: MessageSyncQuery,
  ) {
    const cursor = query.cursor
      ? decodeSyncCursor(query.cursor, id)
      : undefined;
    return this.database.db.transaction(async (tx) => {
      await this.requireConversation(tx, staff, id);
      const visible = this.visibleHistory(tx, staff, id);
      const rows = query.validateOnly
        ? []
        : await tx
            .with(visible)
            .select({
              ...this.historyFields(visible),
              changedAt: preciseTime(visible.inboxChangedAt),
            })
            .from(visible)
            .where(
              and(
                isNotNull(visible.inboxChangedAt),
                cursor
                  ? sql`(${visible.inboxChangedAt}, ${visible.id}) >
            (${cursor.changedAt}::timestamptz, ${cursor.id}::uuid)`
                  : undefined,
              ),
            )
            .orderBy(asc(visible.inboxChangedAt), asc(visible.id))
            .limit(query.limit + 1);
      const page = rows.slice(0, query.limit);
      const last = page.at(-1);
      const known = query.known?.length
        ? await tx
            .with(visible)
            .select({
              id: visible.id,
              leadId: visible.leadId,
              readAt: visible.readAt,
              ...(this.canReview(staff)
                ? { processingStatus: visible.processingStatus }
                : {}),
            })
            .from(visible)
            .where(inArray(visible.id, query.known))
        : [];
      return {
        items: page.map(({ changedAt: _changedAt, ...row }) =>
          this.historyItem(staff, row),
        ),
        cursor: last
          ? this.syncCursor(id, { id: last.id, changedAt: last.changedAt })
          : (query.cursor ?? null),
        hasMore: rows.length > query.limit,
        known: known.map(({ id, leadId, readAt, ...metadata }) => ({
          id,
          leadId,
          readAt,
          ...(metadata.processingStatus ? metadata : {}),
        })),
      };
    }, readSnapshot);
  }

  private async countUnread(tx: Transaction, staff: StaffIdentity) {
    const visible = this.visibleMessages(tx, staff);
    const [result] = await tx
      .with(visible)
      .select({
        unreadMessages: count(),
        unreadConversations:
          sql<number>`count(distinct ${visible.conversationId})`.mapWith(
            Number,
          ),
        assignedUnreadMessages:
          sql<number>`count(${visible.assignedTo})`.mapWith(Number),
        assignedToMeUnreadMessages:
          sql<number>`count(*) filter (where ${visible.assignedTo} = ${staff.id})`.mapWith(
            Number,
          ),
        ...(this.canReview(staff)
          ? {
              unassignedUnreadMessages:
                sql<number>`count(*) filter (where ${visible.assignedTo} is null)`.mapWith(
                  Number,
                ),
              reviewUnreadMessages:
                sql<number>`count(*) filter (where ${visible.processingStatus} = 'needs_review')`.mapWith(
                  Number,
                ),
            }
          : {}),
      })
      .from(visible)
      .where(isNull(visible.readAt));
    return result;
  }

  getUnreadCounts(staff: StaffIdentity, query: UnreadQuery) {
    return this.database.db.transaction(async (tx) => {
      const totals = await this.countUnread(tx, staff);
      if (!query.notifications) return totals;
      const {
        rows: [snapshot],
      } = await tx.execute<{ asOf: string }>(sql`
        select ${preciseTime(sql`transaction_timestamp()`)} as "asOf"
      `);
      const { staffPreferences } = staffSettingsSchema;
      const [settings] = query.since
        ? await tx
            .select({
              inApp: staffPreferences.inApp,
              whatsapp: staffPreferences.whatsapp,
            })
            .from(staffPreferences)
            .where(eq(staffPreferences.userId, staff.id))
        : [];
      const visible = this.visibleMessages(tx, staff);
      const items =
        query.since && (!settings || (settings.inApp && settings.whatsapp))
          ? await tx
              .with(visible)
              .select({
                id: visible.id,
                conversationId: visible.conversationId,
                receivedAt: visible.receivedAt,
              })
              .from(visible)
              .where(
                and(
                  isNull(visible.readAt),
                  sql`${visible.receivedAt} >= ${query.since}::timestamptz`,
                ),
              )
              .orderBy(desc(visible.receivedAt), desc(visible.id))
              .limit(50)
          : [];
      return { ...totals, notifications: { asOf: snapshot.asOf, items } };
    }, readSnapshot);
  }

  async markRead(staff: StaffIdentity, id: string, messageIds: string[]) {
    return this.database.db.transaction(async (tx) => {
      const requested = await tx
        .select({ id: messages.id, leadId: messages.leadId })
        .from(messages)
        .leftJoin(leads, eq(leads.id, messages.leadId))
        .where(
          and(this.messageScope(staff, id), inArray(messages.id, messageIds)),
        )
        .orderBy(asc(messages.id))
        .for('share', { of: messages });
      if (requested.length !== messageIds.length)
        throw new NotFoundException('Conversation or messages not found');
      const leadIds = requested.flatMap(({ leadId }) =>
        leadId ? [leadId] : [],
      );
      if (leadIds.length) {
        await tx
          .select({ id: leads.id })
          .from(leads)
          .where(inArray(leads.id, leadIds))
          .orderBy(asc(leads.id))
          .for('share');
      }
      const visible = this.visibleMessages(tx, staff, id);
      const authorized = await tx
        .with(visible)
        .select({ id: visible.id })
        .from(visible)
        .where(inArray(visible.id, messageIds));
      if (authorized.length !== messageIds.length)
        throw new NotFoundException('Conversation or messages not found');
      await tx
        .insert(reads)
        .values(
          requested.map((message) => ({
            inboundMessageId: message.id,
            staffUserId: staff.id,
          })),
        )
        .onConflictDoNothing({
          target: [reads.inboundMessageId, reads.staffUserId],
        });
      const [{ unreadCount }] = await tx
        .with(visible)
        .select({ unreadCount: count() })
        .from(visible)
        .where(isNull(visible.readAt));
      return {
        conversationId: id.toLowerCase(),
        unreadCount,
        totals: await this.countUnread(tx, staff),
      };
    });
  }

  async listNotes(
    staff: StaffIdentity,
    id: string,
    { page, limit }: Pagination,
  ) {
    return this.database.db.transaction(async (tx) => {
      await this.requireConversation(tx, staff, id);
      const visible = this.visibleMessages(tx, staff, id);
      const attachedLead = tx
        .select({ id: visible.leadId })
        .from(visible)
        .where(eq(visible.leadId, activities.leadId));
      const condition = and(
        eq(activities.type, 'note'),
        sql`${activities.details}->>'conversationId' = ${id.toLowerCase()}`,
        exists(attachedLead),
      );
      const rows = await tx
        .with(visible)
        .select({
          id: activities.id,
          leadId: activities.leadId,
          content: activities.description,
          createdAt: activities.createdAt,
          authorId: activities.performedBy,
          authorName: user.name,
        })
        .from(activities)
        .leftJoin(user, eq(user.id, activities.performedBy))
        .where(condition)
        .orderBy(desc(activities.createdAt), desc(activities.id))
        .limit(limit)
        .offset((page - 1) * limit);
      const [{ total }] = await tx
        .with(visible)
        .select({ total: count() })
        .from(activities)
        .where(condition);
      return {
        items: rows.map(({ authorId, authorName, ...note }) => ({
          ...note,
          conversationId: id.toLowerCase(),
          author: authorId ? { id: authorId, name: authorName } : null,
        })),
        total,
        page,
        limit,
      };
    }, readSnapshot);
  }

  async createNote(staff: StaffIdentity, id: string, input: InboxNoteInput) {
    return this.database.db.transaction(async (tx) => {
      const [linked] = await tx
        .select({ id: messages.id })
        .from(messages)
        .innerJoin(leads, eq(leads.id, messages.leadId))
        .where(
          and(this.messageScope(staff, id), eq(messages.leadId, input.leadId)),
        )
        .orderBy(asc(messages.id))
        .limit(1)
        .for('share', { of: messages });
      if (!linked)
        throw new NotFoundException('Conversation or lead not found');
      const [lead] = await tx
        .select({ id: leads.id })
        .from(leads)
        .where(
          and(
            eq(leads.id, input.leadId),
            this.crm.leadScope(staff, 'read'),
            this.crm.leadScope(staff, 'update'),
          ),
        )
        .for('update');
      if (!lead) throw new NotFoundException('Conversation or lead not found');
      const conversationId = id.toLowerCase();
      const note = await this.crm.recordActivity(
        tx,
        lead.id,
        { type: 'note', description: input.content },
        staff.id,
        { conversationId },
      );
      return {
        id: note.id,
        conversationId,
        leadId: note.leadId,
        content: note.description,
        createdAt: note.createdAt,
        author: { id: staff.id, name: staff.name },
      };
    });
  }
}
