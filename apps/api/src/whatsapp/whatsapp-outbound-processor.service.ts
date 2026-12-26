import { randomUUID } from 'node:crypto';
import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { whatsappSchema } from '@house-unlimited/database';
import { and, asc, eq, sql } from 'drizzle-orm';

import { DatabaseService } from '../database/database.service.js';
import { WhatsAppApiClient } from './whatsapp-api-client.js';
import { WhatsAppDeliveryService } from './whatsapp-delivery.service.js';
import { WhatsAppOutboundEligibility } from './whatsapp-outbound-eligibility.service.js';

const { whatsappOutboundMessages: outbox } = whatsappSchema;
type Outbound = typeof outbox.$inferSelect;
const maximumAttempts = 3;
const maxBatch = 10;

@Injectable()
export class WhatsAppOutboundProcessor {
  private readonly logger = new Logger(WhatsAppOutboundProcessor.name);

  constructor(
    private readonly database: DatabaseService,
    private readonly eligibility: WhatsAppOutboundEligibility,
    private readonly provider: WhatsAppApiClient,
    private readonly delivery: WhatsAppDeliveryService,
  ) {}

  @Cron('*/10 * * * * *', {
    name: 'whatsapp-outbound-processor',
    waitForCompletion: true,
  })
  async run() {
    try {
      await this.processPending();
    } catch {
      this.logger.error(
        'WhatsApp outbound processing failed. Unconfirmed claims will expire safely.',
      );
    }
  }

  async processPending() {
    await this.expireClaims();
    if (!this.eligibility.enabled) return;
    for (let index = 0; index < maxBatch; index++) {
      const claim = await this.claim();
      if (!claim) break;
      await this.dispatch(claim);
    }
  }

  private async expireClaims() {
    const expired = and(
      eq(outbox.status, 'sending'),
      sql`${outbox.leaseUntil} <= clock_timestamp()`,
    );
    const rows = await this.database.db
      .select({ id: outbox.id })
      .from(outbox)
      .where(expired)
      .orderBy(asc(outbox.leaseUntil), asc(outbox.id))
      .limit(25);
    for (const { id } of rows) {
      await this.database.db
        .update(outbox)
        .set({
          status: 'unknown_delivery',
          leaseUntil: null,
          updatedAt: new Date(),
          errorCode: 'claim_expired',
          errorDescription: 'Delivery could not be confirmed.',
        })
        .where(and(eq(outbox.id, id), expired));
    }
  }

  private async claim() {
    return this.database.db.transaction(async (tx) => {
      const [next] = await tx
        .select({ id: outbox.id })
        .from(outbox)
        .where(
          and(
            eq(outbox.status, 'queued'),
            sql`${outbox.nextAttemptAt} <= clock_timestamp()`,
          ),
        )
        .orderBy(asc(outbox.nextAttemptAt), asc(outbox.id))
        .limit(1)
        .for('update', { skipLocked: true });
      if (!next) return undefined;
      const [row] = await tx
        .update(outbox)
        .set({
          status: 'sending',
          claimToken: randomUUID(),
          updatedAt: new Date(),
          attemptCount: sql`${outbox.attemptCount} + 1`,
          lastAttemptAt: sql`clock_timestamp()`,
          leaseUntil: sql`clock_timestamp() + interval '60 seconds'`,
          errorCode: null,
          errorDescription: null,
        })
        .where(eq(outbox.id, next.id))
        .returning();
      return row;
    });
  }

  private async recheck(claim: Outbound) {
    return this.database.db.transaction(
      async (tx) => {
        // Every origin is gated by the queue. This phase authorizes staff replies only.
        if (claim.origin !== 'manual' || !claim.sentBy)
          return { reason: 'automation_or_sender_unavailable' };
        const staff = await this.eligibility.staffForDispatch(tx, claim.sentBy);
        if (
          !staff ||
          !staff.permissions.some(
            (permission) =>
              permission === 'leads:read:assigned' ||
              permission === 'leads:read:all',
          ) ||
          !staff.permissions.some(
            (permission) =>
              permission === 'leads:update:assigned' ||
              permission === 'leads:update:all',
          )
        )
          return { reason: 'sender_access_changed' };
        const scope = await this.eligibility.authorizedScope(
          tx,
          staff,
          claim.conversationId,
          claim.leadId,
          true,
        );
        if (!scope) return { reason: 'sender_access_changed' };
        const { conversation } = scope;
        if (
          claim.mode !== this.eligibility.mode ||
          claim.wabaId !== conversation.wabaId ||
          claim.phoneNumberId !== conversation.phoneNumberId ||
          claim.contactId !== scope.contactId ||
          claim.recipientIdentity !== conversation.senderIdentityKey ||
          claim.recipientIdentityType !== conversation.senderIdentityType
        )
          return { reason: 'sending_scope_changed' };
        const allowed = await this.eligibility.evaluate(tx, staff, scope);
        if (!allowed.eligible) return { reason: allowed.reason };
        const [live] = await tx
          .select({ id: outbox.id })
          .from(outbox)
          .where(
            and(
              eq(outbox.id, claim.id),
              eq(outbox.status, 'sending'),
              eq(outbox.claimToken, claim.claimToken!),
              sql`${outbox.leaseUntil} > clock_timestamp() + interval '10 seconds'`,
            ),
          );
        return live
          ? { expiresAt: allowed.windowExpiresAt }
          : { claimUnavailable: true };
      },
      { accessMode: 'read only' },
    );
  }

  private async finish(
    claim: Outbound,
    changes: Pick<
      Partial<Outbound>,
      'status' | 'nextAttemptAt' | 'failedAt' | 'errorCode' | 'errorDescription'
    >,
  ) {
    await this.database.db
      .update(outbox)
      .set({
        ...changes,
        leaseUntil: null,
        claimToken: null,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(outbox.id, claim.id),
          eq(outbox.status, 'sending'),
          eq(outbox.claimToken, claim.claimToken!),
        ),
      );
  }

  private async dispatch(claim: Outbound) {
    const check = await this.recheck(claim);
    if (check.claimUnavailable) return;
    if (!check.expiresAt || check.expiresAt.getTime() <= Date.now()) {
      await this.finish(claim, {
        status: 'cancelled',
        errorCode: check.reason ?? 'service_window_closed',
        errorDescription: 'The reply became ineligible before dispatch.',
      });
      return;
    }
    const result = await this.provider.sendText(claim);
    if (result.kind === 'accepted') {
      await this.delivery.accepted(claim, result.providerMessageId);
      return;
    }
    if (result.kind === 'unknown') {
      await this.finish(claim, {
        status: 'unknown_delivery',
        errorCode: result.errorCode,
        errorDescription:
          'WhatsApp did not confirm receipt. This reply will not be sent again automatically.',
      });
      return;
    }
    if (result.kind === 'retry' && claim.attemptCount < maximumAttempts) {
      const delay = Math.max(
        result.retryAfterMs,
        15_000 * 2 ** (claim.attemptCount - 1),
      );
      const due = Date.now() + delay;
      if (due < check.expiresAt.getTime()) {
        await this.finish(claim, {
          status: 'queued',
          nextAttemptAt: new Date(due),
          errorCode: result.errorCode,
          errorDescription:
            'WhatsApp rate limited this reply. A retry is scheduled.',
        });
        return;
      }
    }
    await this.finish(claim, {
      status: 'failed',
      failedAt: new Date(),
      errorCode: result.errorCode,
      errorDescription:
        'WhatsApp rejected the reply or the safe retry window closed.',
    });
  }
}
