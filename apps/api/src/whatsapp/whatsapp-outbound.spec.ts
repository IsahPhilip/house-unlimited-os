import { randomUUID } from 'node:crypto';
import { ConfigService } from '@nestjs/config';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { WhatsAppApiClient } from './whatsapp-api-client.js';
import { applyDeliveryEvent } from './whatsapp-delivery.service.js';
import {
  supportedGraphVersion,
  validateOutboundEnv,
} from './whatsapp-outbound.config.js';
import { classifyPreferenceRequest } from './whatsapp-outbound.service.js';

const wabaId = '1234';
const phoneNumberId = '4321';
const recipientIdentity = '+12025550171';
const enabled = {
  WHATSAPP_WEBHOOK_ENABLED: 'true',
  WHATSAPP_OUTBOUND_ENABLED: 'true',
  WHATSAPP_OUTBOUND_MODE: 'mock',
  WHATSAPP_WABA_ID: wabaId,
  WHATSAPP_PHONE_NUMBER_ID: phoneNumberId,
};
const message = {
  id: randomUUID(),
  mode: 'mock' as const,
  wabaId,
  phoneNumberId,
  recipientIdentity,
  recipientIdentityType: 'phone',
  content: 'Synthetic staff reply',
};

afterEach(() => vi.unstubAllGlobals());

describe('controlled WhatsApp transport', () => {
  it('defaults to disabled mock mode and refuses automation and unrecognized modes or versions', () => {
    expect(validateOutboundEnv({})).toMatchObject({
      WHATSAPP_OUTBOUND_ENABLED: 'false',
      WHATSAPP_OUTBOUND_MODE: 'mock',
      WHATSAPP_AUTOMATION_ENABLED: 'false',
    });
    expect(() =>
      validateOutboundEnv({ ...enabled, WHATSAPP_AUTOMATION_ENABLED: 'true' }),
    ).toThrow('WHATSAPP_AUTOMATION_ENABLED');
    expect(() =>
      validateOutboundEnv({ ...enabled, WHATSAPP_OUTBOUND_MODE: 'live' }),
    ).toThrow('WHATSAPP_OUTBOUND_MODE');
    expect(() =>
      validateOutboundEnv({ ...enabled, WHATSAPP_GRAPH_API_VERSION: 'v1.0' }),
    ).toThrow('WHATSAPP_GRAPH_API_VERSION');
    expect(() =>
      validateOutboundEnv({ ...enabled, WHATSAPP_OUTBOUND_MODE: 'test' }),
    ).toThrow('WHATSAPP_TEST_PHONE_NUMBER_ID');
  });

  it('makes no fetch in mock mode or when the sender or recipient fails test safeguards', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const mock = new WhatsAppApiClient(new ConfigService(enabled));
    await expect(mock.sendText(message)).resolves.toEqual({
      kind: 'accepted',
      providerMessageId: `mock-${message.id}`,
    });
    await expect(
      mock.sendText({ ...message, phoneNumberId: '555' }),
    ).resolves.toMatchObject({ kind: 'rejected' });
    const test = new WhatsAppApiClient(
      new ConfigService({
        ...enabled,
        WHATSAPP_OUTBOUND_MODE: 'test',
        WHATSAPP_GRAPH_API_VERSION: supportedGraphVersion,
        WHATSAPP_TEST_PHONE_NUMBER_ID: phoneNumberId,
        WHATSAPP_TEST_RECIPIENTS: '+12025550172',
        WHATSAPP_ACCESS_TOKEN: randomUUID(),
      }),
    );
    await expect(
      test.sendText({ ...message, mode: 'test' }),
    ).resolves.toMatchObject({ kind: 'rejected' });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('validates provider acceptance, rate limits, rejected sends and uncertain responses', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        Response.json({
          messaging_product: 'whatsapp',
          messages: [{ id: 'wamid.fixture' }],
        }),
      )
      .mockResolvedValueOnce(
        Response.json(
          { error: { code: 130429 } },
          { status: 429, headers: { 'retry-after': '30' } },
        ),
      )
      .mockResolvedValueOnce(
        Response.json({ error: { code: 131047 } }, { status: 400 }),
      )
      .mockResolvedValueOnce(
        Response.json({ error: { code: 131000 } }, { status: 503 }),
      )
      .mockResolvedValueOnce(Response.json({ messages: [] }))
      .mockRejectedValueOnce(new DOMException('Timed out', 'TimeoutError'));
    vi.stubGlobal('fetch', fetchMock);
    const client = new WhatsAppApiClient(
      new ConfigService({
        ...enabled,
        WHATSAPP_OUTBOUND_MODE: 'test',
        WHATSAPP_GRAPH_API_VERSION: supportedGraphVersion,
        WHATSAPP_TEST_PHONE_NUMBER_ID: phoneNumberId,
        WHATSAPP_TEST_RECIPIENTS: recipientIdentity,
        WHATSAPP_ACCESS_TOKEN: randomUUID(),
      }),
    );
    const test = { ...message, mode: 'test' as const };
    await expect(client.sendText(test)).resolves.toEqual({
      kind: 'accepted',
      providerMessageId: 'wamid.fixture',
    });
    expect(fetchMock.mock.calls[0][0]).toBe(
      `https://graph.facebook.com/${supportedGraphVersion}/${phoneNumberId}/messages`,
    );
    const options = fetchMock.mock.calls[0][1] as RequestInit;
    expect(options.redirect).toBe('error');
    if (typeof options.body !== 'string')
      throw new Error('Expected a JSON provider request');
    expect(JSON.parse(options.body)).toMatchObject({
      to: recipientIdentity.slice(1),
      biz_opaque_callback_data: message.id,
      text: { preview_url: false, body: message.content },
    });
    await expect(client.sendText(test)).resolves.toEqual({
      kind: 'retry',
      errorCode: 'meta_130429',
      retryAfterMs: 30_000,
    });
    await expect(client.sendText(test)).resolves.toMatchObject({
      kind: 'rejected',
    });
    for (let index = 0; index < 3; index++) {
      await expect(client.sendText(test)).resolves.toMatchObject({
        kind: 'unknown',
      });
    }
  });
});

it('recognizes explicit opt-outs and sends ambiguous requests to human review', () => {
  expect(classifyPreferenceRequest('  PLEASE   UNSUBSCRIBE ME!  ')).toBe(
    'opt_out',
  );
  expect(
    classifyPreferenceRequest('How do I unsubscribe from the other list?'),
  ).toBe('review');
  expect(classifyPreferenceRequest('Can I view this apartment?')).toBeNull();
});

it('records out-of-order events without regressing a confirmed read', () => {
  const base = {
    status: 'unknown_delivery' as const,
    sentAt: null,
    deliveredAt: null,
    readAt: null,
    failedAt: null,
    errorCode: null,
    errorDescription: null,
  };
  const read = new Date('2026-01-01T01:00:00Z');
  const sent = new Date('2026-01-01T00:59:00Z');
  const failure = new Date('2026-01-01T00:58:00Z');
  const events = [
    {
      status: 'read' as const,
      providerTimestamp: read,
      errorCode: null,
      errorDescription: null,
    },
    {
      status: 'failed' as const,
      providerTimestamp: failure,
      errorCode: 'meta_131026',
      errorDescription: 'Delivery failed.',
    },
    {
      status: 'sent' as const,
      providerTimestamp: sent,
      errorCode: null,
      errorDescription: null,
    },
  ];
  expect(
    events.reduce<Parameters<typeof applyDeliveryEvent>[0]>(
      applyDeliveryEvent,
      base,
    ),
  ).toMatchObject({
    status: 'read',
    readAt: read,
    sentAt: sent,
    failedAt: failure,
    errorCode: null,
  });
});
