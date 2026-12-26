import { normalizeWhatsAppPhone } from './whatsapp-identity.js';

export const supportedGraphVersion = 'v24.0';
export type OutboundMode = 'mock' | 'test';

export function testRecipients(value: unknown) {
  if (typeof value !== 'string' || !value.trim()) return [];
  const recipients = value.split(',').map((phone) => phone.trim());
  if (recipients.some((phone) => phone !== normalizeWhatsAppPhone(phone))) {
    throw new Error(
      'WHATSAPP_TEST_RECIPIENTS must contain comma-separated E.164 numbers',
    );
  }
  return [...new Set(recipients)];
}

export function validateOutboundEnv(config: Record<string, unknown>) {
  const enabled = config.WHATSAPP_OUTBOUND_ENABLED ?? 'false';
  const mode = config.WHATSAPP_OUTBOUND_MODE ?? 'mock';
  const automation = config.WHATSAPP_AUTOMATION_ENABLED ?? 'false';
  const version = config.WHATSAPP_GRAPH_API_VERSION || supportedGraphVersion;
  if (enabled !== 'true' && enabled !== 'false')
    throw new Error('WHATSAPP_OUTBOUND_ENABLED must be true or false');
  if (mode !== 'mock' && mode !== 'test')
    throw new Error('WHATSAPP_OUTBOUND_MODE must be mock or test');
  if (automation !== 'false')
    throw new Error('WHATSAPP_AUTOMATION_ENABLED must be false in Phase 7E.1');
  if (version !== supportedGraphVersion)
    throw new Error(
      `WHATSAPP_GRAPH_API_VERSION must be ${supportedGraphVersion}`,
    );
  if (enabled === 'true' && config.WHATSAPP_WEBHOOK_ENABLED !== 'true')
    throw new Error(
      'Outbound messaging requires the verified WhatsApp webhook',
    );

  const recipients = testRecipients(config.WHATSAPP_TEST_RECIPIENTS);
  if (enabled === 'true' && mode === 'test') {
    const phone = config.WHATSAPP_TEST_PHONE_NUMBER_ID;
    if (
      typeof phone !== 'string' ||
      !/^\d{1,100}$/.test(phone) ||
      phone !== config.WHATSAPP_PHONE_NUMBER_ID
    )
      throw new Error(
        'WHATSAPP_TEST_PHONE_NUMBER_ID must match the configured Meta test webhook number',
      );
    if (!recipients.length)
      throw new Error(
        'WHATSAPP_TEST_RECIPIENTS is required in enabled test mode',
      );
    if (
      typeof config.WHATSAPP_ACCESS_TOKEN !== 'string' ||
      !config.WHATSAPP_ACCESS_TOKEN.trim()
    )
      throw new Error('WHATSAPP_ACCESS_TOKEN is required in enabled test mode');
  }

  return {
    WHATSAPP_OUTBOUND_ENABLED: enabled,
    WHATSAPP_OUTBOUND_MODE: mode,
    WHATSAPP_AUTOMATION_ENABLED: automation,
    WHATSAPP_GRAPH_API_VERSION: version,
  };
}
