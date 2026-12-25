import { describe, expect, it } from 'vitest';

import {
  conversationQuery,
  decodeMessageCursor,
  encodeMessageCursor,
  markReadInput,
  messageQuery,
  resolveReviewInput,
} from './whatsapp-inbox.validation.js';

const conversationId = '018550cb-93d5-7f84-a2f1-f85cc1c38aac';
const id = '018550cb-93d5-7f84-a2f1-f85cc1c38aab';

describe('WhatsApp inbox validation', () => {
  it('round-trips exact message cursor timestamps and binds the cursor to the conversation', () => {
    const value = {
      conversationId,
      id,
      providerTimestamp: '2026-01-01T12:00:00.012346Z',
      receivedAt: '2026-01-01T12:00:01.123456Z',
    };
    const cursor = encodeMessageCursor(value);
    expect(decodeMessageCursor(cursor, conversationId)).toEqual(value);
    expect(() => decodeMessageCursor(cursor, id)).toThrow(
      'Invalid message cursor',
    );
    expect(() => decodeMessageCursor('bad', conversationId)).toThrow(
      'Invalid message cursor',
    );
  });

  it('bounds page sizes and distinguishes literal boolean filters', () => {
    expect(conversationQuery.parse({ unreadOnly: 'false' })).toMatchObject({
      page: 1,
      limit: 20,
      unreadOnly: false,
    });
    expect(messageQuery.parse({}).limit).toBe(30);
    expect(messageQuery.safeParse({ limit: 101 }).success).toBe(false);
    expect(
      conversationQuery.safeParse({ unassigned: 'true', assignedToMe: 'true' })
        .success,
    ).toBe(false);
  });

  it('bounds and normalizes receipt batches and requires a resolution note', () => {
    expect(
      markReadInput.parse({ messageIds: [id, id.toUpperCase()] }).messageIds,
    ).toEqual([id]);
    expect(
      markReadInput.safeParse({
        messageIds: Array.from({ length: 101 }, () => id),
      }).success,
    ).toBe(false);
    expect(
      resolveReviewInput.safeParse({ action: 'link', leadId: id, note: '  ' })
        .success,
    ).toBe(false);
    expect(
      resolveReviewInput.safeParse({
        action: 'create_lead',
        lead: { contact: { phone: '+12025550111' } },
        note: 'fixture',
      }).success,
    ).toBe(false);
  });
});
