import { BadRequestException } from '@nestjs/common';
import { crmSchema } from '@house-unlimited/database';
import { z } from 'zod';

import { createLeadSchema, paginationSchema } from '../crm/crm.validation.js';

const flag = z
  .enum(['true', 'false'])
  .transform((value) => value === 'true')
  .optional();
const note = z.string().trim().min(1).max(4000);
const messageId = z.uuid().transform((value) => value.toLowerCase());

export const conversationQuery = paginationSchema
  .extend({
    q: z.string().trim().max(100).optional(),
    unreadOnly: flag,
    assignedToMe: flag,
    unassigned: flag,
    needsReview: flag,
    leadStatus: z.enum(crmSchema.leadStatusEnum.enumValues).optional(),
    assignedTo: z.string().trim().min(1).max(200).optional(),
  })
  .refine(
    ({ assignedToMe, unassigned, assignedTo }) =>
      Number(Boolean(assignedToMe)) +
        Number(Boolean(unassigned)) +
        Number(Boolean(assignedTo)) <=
      1,
    {
      path: ['assignedTo'],
      message: 'Choose one assignment filter',
    },
  );

export const messageQuery = z.strictObject({
  cursor: z
    .string()
    .min(1)
    .max(400)
    .regex(/^[A-Za-z0-9_-]+$/)
    .optional(),
  limit: paginationSchema.shape.limit.default(30),
});

export const messageSyncQuery = messageQuery.extend({
  known: z
    .string()
    .max(3700)
    .transform((value) => value.split(','))
    .pipe(z.array(messageId).max(100))
    .optional(),
  validateOnly: flag,
});

export const unreadQuery = z.strictObject({
  notifications: flag,
  since: z.iso.datetime().optional(),
});

const cursorSchema = z.strictObject({
  conversationId: messageId,
  providerTimestamp: z.iso.datetime({ precision: 6 }),
  receivedAt: z.iso.datetime({ precision: 6 }),
  id: messageId,
});

const syncCursorSchema = cursorSchema
  .pick({ conversationId: true, id: true })
  .extend({ changedAt: z.iso.datetime({ precision: 6 }) });

export function encodeMessageCursor(
  cursor: z.output<typeof cursorSchema | typeof syncCursorSchema>,
) {
  return Buffer.from(JSON.stringify(cursor)).toString('base64url');
}

export function decodeMessageCursor(cursor: string, conversationId: string) {
  return decodeCursor(cursorSchema, cursor, conversationId);
}

export function decodeSyncCursor(cursor: string, conversationId: string) {
  return decodeCursor(syncCursorSchema, cursor, conversationId);
}

function decodeCursor<T extends { conversationId: string }>(
  validator: z.ZodType<T>,
  cursor: string,
  conversationId: string,
) {
  try {
    const raw = Buffer.from(cursor, 'base64url');
    if (raw.toString('base64url') === cursor) {
      const value = validator.safeParse(JSON.parse(raw.toString('utf8')));
      if (
        value.success &&
        value.data.conversationId === conversationId.toLowerCase()
      )
        return value.data;
    }
  } catch {
    // Invalid input receives the same response as an invalid cursor shape.
  }
  throw new BadRequestException('Invalid message cursor');
}

export const markReadInput = z.strictObject({
  messageIds: z
    .array(messageId)
    .min(1)
    .max(100)
    .transform((ids) => [...new Set(ids)]),
});

export const inboxNoteInput = z.strictObject({
  leadId: messageId,
  content: note,
});

export const reviewQuery = paginationSchema.extend({
  reason: z.string().trim().min(1).max(100).optional(),
});

const reviewLeadInput = createLeadSchema.omit({
  contact: true,
  channel: true,
  source: true,
  initialNote: true,
});

export const resolveReviewInput = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('link'), leadId: messageId, note }),
  z.strictObject({
    action: z.literal('create_lead'),
    lead: reviewLeadInput.default({}),
    note,
  }),
]);

export type ConversationQuery = z.output<typeof conversationQuery>;
export type MessageQuery = z.output<typeof messageQuery>;
export type MessageSyncQuery = z.output<typeof messageSyncQuery>;
export type UnreadQuery = z.output<typeof unreadQuery>;
export type InboxNoteInput = z.output<typeof inboxNoteInput>;
export type ReviewQuery = z.output<typeof reviewQuery>;
export type ResolveReviewInput = z.output<typeof resolveReviewInput>;
