import { Injectable } from '@nestjs/common';
import { whatsappSchema } from '@house-unlimited/database';
import { and, asc, eq, isNull, or, sql } from 'drizzle-orm';

import { DatabaseService } from '../database/database.service.js';
import { normalizeWhatsAppPhone } from './whatsapp-identity.js';
import type { OutboundTransaction } from './whatsapp-outbound-eligibility.service.js';

const { whatsappDeliveryEvents: events, whatsappOutboundMessages: outbox } =
  whatsappSchema;
type Outbound = typeof outbox.$inferSelect;
type Event = typeof events.$inferSelect;
type ProviderScope = Pick<
  Event,
  'wabaId' | 'phoneNumberId' | 'providerMessageId'
>;
type Delivery = Pick<
  Outbound,
  | 'status'
  | 'sentAt'
  | 'deliveredAt'
  | 'readAt'
  | 'failedAt'
  | 'errorCode'
  | 'errorDescription'
>;

const precedence: Record<Outbound['status'], number> = {
  queued: 0,
  sending: 1,
  unknown_delivery: 2,
  accepted: 3,
  sent: 4,
  failed: 5,
  delivered: 6,
  read: 7,
  cancelled: 8,
};

function firstTime(current: Date | null, next: Date) {
  return current && current <= next ? current : next;
}

export function applyDeliveryEvent(
  state: Delivery,
  event: Pick<
    Event,
    'status' | 'providerTimestamp' | 'errorCode' | 'errorDescription'
  >,
): Delivery {
  const timeField = {
    sent: 'sentAt',
    delivered: 'deliveredAt',
    read: 'readAt',
    failed: 'failedAt',
  } as const;
  const field = timeField[event.status];
  const next = {
    ...state,
    [field]: firstTime(state[field], event.providerTimestamp),
  };
  if (
    precedence[event.status] <= precedence[state.status] ||
    (event.status === 'failed' &&
      state.sentAt &&
      event.providerTimestamp < state.sentAt)
  )
    return next;
  return {
    ...next,
    status: event.status,
    errorCode: event.status === 'failed' ? event.errorCode : null,
    errorDescription: event.status === 'failed' ? event.errorDescription : null,
  };
}

@Injectable()
export class WhatsAppDeliveryService {
  constructor(private readonly database: DatabaseService) {}

  private async lockProvider(tx: OutboundTransaction, scope: ProviderScope) {
    const key = JSON.stringify([
      scope.wabaId,
      scope.phoneNumberId,
      scope.providerMessageId,
    ]);
    await tx.execute(
      sql`select pg_advisory_xact_lock(hashtextextended(${key}, 0))`,
    );
  }

  private eventScope(scope: ProviderScope) {
    return and(
      eq(events.wabaId, scope.wabaId),
      eq(events.phoneNumberId, scope.phoneNumberId),
      eq(events.providerMessageId, scope.providerMessageId),
    );
  }

  private async reconcile(
    tx: OutboundTransaction,
    row: Outbound,
    scope: ProviderScope,
  ) {
    const condition = and(
      this.eventScope(scope),
      isNull(events.outboundMessageId),
    );
    const pending = await tx
      .select()
      .from(events)
      .where(condition)
      .orderBy(asc(events.providerTimestamp), asc(events.id));
    if (!pending.length) return;
    const initial: Delivery = {
      status: row.status,
      sentAt: row.sentAt,
      deliveredAt: row.deliveredAt,
      readAt: row.readAt,
      failedAt: row.failedAt,
      errorCode: row.errorCode,
      errorDescription: row.errorDescription,
    };
    const delivery = pending.reduce(applyDeliveryEvent, initial);
    await tx.update(events).set({ outboundMessageId: row.id }).where(condition);
    await tx
      .update(outbox)
      .set({ ...delivery, updatedAt: new Date() })
      .where(eq(outbox.id, row.id));
  }

  async receive(event: typeof events.$inferInsert & { recipient?: string }) {
    const { recipient, ...record } = event;
    return this.database.db.transaction(async (tx) => {
      await this.lockProvider(tx, record);
      await tx.insert(events).values(record).onConflictDoNothing();
      const scope = and(
        eq(outbox.wabaId, event.wabaId),
        eq(outbox.phoneNumberId, event.phoneNumberId),
        eq(outbox.mode, 'test'),
      );
      const [matched] = await tx
        .select()
        .from(outbox)
        .where(
          and(scope, eq(outbox.providerMessageId, event.providerMessageId)),
        )
        .for('update');
      let row: Outbound | undefined = matched;
      if (!row && event.callbackId) {
        [row] = await tx
          .select()
          .from(outbox)
          .where(
            and(
              scope,
              eq(outbox.id, event.callbackId),
              isNull(outbox.providerMessageId),
              or(
                eq(outbox.status, 'sending'),
                eq(outbox.status, 'unknown_delivery'),
              ),
            ),
          )
          .for('update');
        if (
          row &&
          (!recipient ||
            normalizeWhatsAppPhone(recipient) === row.recipientIdentity)
        ) {
          [row] = await tx
            .update(outbox)
            .set({
              providerMessageId: event.providerMessageId,
              updatedAt: new Date(),
            })
            .where(eq(outbox.id, row.id))
            .returning();
        } else {
          row = undefined;
        }
      }
      if (row) await this.reconcile(tx, row, record);
    });
  }

  async accepted(claim: Outbound, providerMessageId: string) {
    const scope = {
      wabaId: claim.wabaId,
      phoneNumberId: claim.phoneNumberId,
      providerMessageId,
    };
    await this.database.db.transaction(async (tx) => {
      await this.lockProvider(tx, scope);
      const [row] = await tx
        .select()
        .from(outbox)
        .where(
          and(
            eq(outbox.id, claim.id),
            eq(outbox.claimToken, claim.claimToken!),
          ),
        )
        .for('update');
      if (
        !row ||
        (row.providerMessageId && row.providerMessageId !== providerMessageId)
      )
        return;
      const [owner] = await tx
        .select({ id: outbox.id })
        .from(outbox)
        .where(
          and(
            eq(outbox.wabaId, scope.wabaId),
            eq(outbox.phoneNumberId, scope.phoneNumberId),
            eq(outbox.providerMessageId, providerMessageId),
          ),
        );
      if (owner && owner.id !== row.id) return;
      const awaitingConfirmation =
        row.status === 'sending' || row.status === 'unknown_delivery';
      const [saved] = await tx
        .update(outbox)
        .set({
          providerMessageId,
          acceptedAt: row.acceptedAt ?? new Date(),
          status: awaitingConfirmation ? 'accepted' : row.status,
          errorCode: awaitingConfirmation ? null : row.errorCode,
          errorDescription: awaitingConfirmation ? null : row.errorDescription,
          claimToken: null,
          leaseUntil: null,
          updatedAt: new Date(),
        })
        .where(eq(outbox.id, row.id))
        .returning();
      await this.reconcile(tx, saved, scope);
    });
  }
}
