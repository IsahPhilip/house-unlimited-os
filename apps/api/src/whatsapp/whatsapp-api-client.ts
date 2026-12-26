import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { z } from 'zod';

import {
  supportedGraphVersion,
  testRecipients,
} from './whatsapp-outbound.config.js';
import type { OutboundMode } from './whatsapp-outbound.config.js';

const providerMessageId = z
  .string()
  .min(1)
  .max(512)
  .regex(/^wamid\.[A-Za-z0-9_.=+/-]+$/);
const acceptedResponse = z.object({
  messaging_product: z.literal('whatsapp'),
  messages: z.tuple([z.object({ id: providerMessageId })]),
});
const errorResponse = z.object({
  error: z.object({ code: z.number().int().positive().max(9999999) }),
});
const retryableCodes = new Set([4, 17, 613, 80007, 80008, 130429, 131056]);
const rejectedCodes = new Set([
  10, 100, 190, 200, 131005, 131008, 131009, 131021, 131026, 131030, 131047,
  131051,
]);

export type SendResult =
  | { kind: 'accepted'; providerMessageId: string }
  | { kind: 'retry'; errorCode: string; retryAfterMs: number }
  | { kind: 'rejected' | 'unknown'; errorCode: string };

function retryAfter(value: string | null) {
  if (!value) return 0;
  const delay = /^\d+$/.test(value)
    ? Number(value) * 1000
    : Date.parse(value) - Date.now();
  return Number.isFinite(delay) ? Math.max(0, delay) : 0;
}

export function safeDeliveryError(code: number | undefined) {
  return {
    errorCode: code ? `meta_${code}` : 'meta_delivery_failed',
    errorDescription: 'WhatsApp reported a delivery failure.',
  };
}

@Injectable()
export class WhatsAppApiClient {
  constructor(private readonly config: ConfigService) {}

  async sendText(message: {
    id: string;
    mode: OutboundMode;
    wabaId: string;
    phoneNumberId: string;
    recipientIdentity: string;
    recipientIdentityType: string;
    content: string;
  }): Promise<SendResult> {
    const mode = this.config.get<string>('WHATSAPP_OUTBOUND_MODE', 'mock');
    const number = this.config.get<string>('WHATSAPP_PHONE_NUMBER_ID');
    if (
      this.config.get('WHATSAPP_OUTBOUND_ENABLED') !== 'true' ||
      mode !== message.mode ||
      !number ||
      !/^\d{1,100}$/.test(number) ||
      number !== message.phoneNumberId ||
      this.config.get('WHATSAPP_WABA_ID') !== message.wabaId ||
      message.recipientIdentityType !== 'phone'
    ) {
      return { kind: 'rejected', errorCode: 'sending_scope_changed' };
    }
    if (mode === 'mock') {
      return { kind: 'accepted', providerMessageId: `mock-${message.id}` };
    }

    const token = this.config.get<string>('WHATSAPP_ACCESS_TOKEN');
    const version = this.config.get<string>('WHATSAPP_GRAPH_API_VERSION');
    if (
      mode !== 'test' ||
      !token ||
      version !== supportedGraphVersion ||
      number !== this.config.get('WHATSAPP_TEST_PHONE_NUMBER_ID') ||
      !testRecipients(this.config.get('WHATSAPP_TEST_RECIPIENTS')).includes(
        message.recipientIdentity,
      )
    ) {
      return {
        kind: 'rejected',
        errorCode: 'test_recipient_or_config_not_allowed',
      };
    }

    try {
      const response = await fetch(
        `https://graph.facebook.com/${version}/${number}/messages`,
        {
          method: 'POST',
          redirect: 'error',
          signal: AbortSignal.timeout(10_000),
          headers: {
            authorization: `Bearer ${token}`,
            'content-type': 'application/json',
          },
          body: JSON.stringify({
            messaging_product: 'whatsapp',
            recipient_type: 'individual',
            to: message.recipientIdentity.slice(1),
            type: 'text',
            text: { preview_url: false, body: message.content },
            biz_opaque_callback_data: message.id,
          }),
        },
      );
      const body: unknown = await response.json();
      if (response.ok) {
        const accepted = acceptedResponse.safeParse(body);
        return accepted.success
          ? {
              kind: 'accepted',
              providerMessageId: accepted.data.messages[0].id,
            }
          : { kind: 'unknown', errorCode: 'invalid_provider_response' };
      }
      const failure = errorResponse.safeParse(body);
      if (
        failure.success &&
        response.status >= 400 &&
        response.status < 500 &&
        response.status !== 408
      ) {
        const code = failure.data.error.code;
        const errorCode = `meta_${code}`;
        if (retryableCodes.has(code)) {
          return {
            kind: 'retry',
            errorCode,
            retryAfterMs: retryAfter(response.headers.get('Retry-After')),
          };
        }
        if (rejectedCodes.has(code)) return { kind: 'rejected', errorCode };
      }
      return { kind: 'unknown', errorCode: 'unconfirmed_provider_response' };
    } catch {
      return { kind: 'unknown', errorCode: 'unconfirmed_provider_response' };
    }
  }
}
