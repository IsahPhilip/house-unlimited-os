import type { z } from 'zod';
import { parsePhoneNumberFromString } from 'libphonenumber-js';

import type {
  inboundMessageSchema,
  webhookValueSchema,
} from './whatsapp.validation.js';

type Message = z.output<typeof inboundMessageSchema>;
type Contact = NonNullable<
  z.output<typeof webhookValueSchema>['contacts']
>[number];

type SenderIdentity = {
  senderIdentityType: 'phone' | 'bsuid' | 'unresolved';
  senderIdentityKey: string;
};

const bsuidPattern = /^[A-Z]{2}\.[a-zA-Z0-9]{1,128}$/;
const parentBsuidPattern = /^[A-Z]{2}\.ENT\.[a-zA-Z0-9]{1,128}$/;

function present(value: string | null | undefined): string | null {
  return value?.trim() ? value : null;
}

export function normalizeWhatsAppPhone(value: string | null | undefined) {
  const digits = value?.trim().replace(/^\+/, '') ?? '';
  if (!/^[1-9]\d{5,14}$/.test(digits)) return null;

  const phone = parsePhoneNumberFromString(`+${digits}`);
  return phone?.isValid() ? phone.number : null;
}

export function resolveSenderIdentity(
  providerMessageId: string,
  senderId: string | null,
  senderBsuid?: string | null,
  senderParentBsuid?: string | null,
): SenderIdentity {
  const phone = normalizeWhatsAppPhone(senderId);
  if (phone) return { senderIdentityType: 'phone', senderIdentityKey: phone };

  if (senderBsuid && bsuidPattern.test(senderBsuid)) {
    return { senderIdentityType: 'bsuid', senderIdentityKey: senderBsuid };
  }
  if (senderParentBsuid && parentBsuidPattern.test(senderParentBsuid)) {
    return {
      senderIdentityType: 'bsuid',
      senderIdentityKey: senderParentBsuid,
    };
  }
  return {
    senderIdentityType: 'unresolved',
    senderIdentityKey: providerMessageId,
  };
}

export function identifyWebhookSender(
  message: Message,
  contacts: Contact[] = [],
) {
  const from = present(message.from);
  const fromBsuid = present(message.from_user_id);
  const fromParentBsuid = present(message.from_parent_user_id);
  const phone = normalizeWhatsAppPhone(from);

  // Enrich sender metadata only from an unambiguous contact with matching identifiers.
  const matches = contacts.filter((contact) => {
    const contactPhone = normalizeWhatsAppPhone(contact.wa_id);
    const contactBsuid = present(contact.user_id);
    const contactParentBsuid = present(contact.parent_user_id);
    const agrees =
      (!phone || !contactPhone || phone === contactPhone) &&
      (!fromBsuid || !contactBsuid || fromBsuid === contactBsuid) &&
      (!fromParentBsuid ||
        !contactParentBsuid ||
        fromParentBsuid === contactParentBsuid);
    return (
      agrees &&
      Boolean(
        (phone && phone === contactPhone) ||
        (fromBsuid &&
          bsuidPattern.test(fromBsuid) &&
          fromBsuid === contactBsuid) ||
        (fromParentBsuid &&
          parentBsuidPattern.test(fromParentBsuid) &&
          fromParentBsuid === contactParentBsuid),
      )
    );
  });
  const contact = matches.length === 1 ? matches[0] : undefined;
  const senderBsuid = fromBsuid ?? present(contact?.user_id);
  const senderParentBsuid = fromParentBsuid ?? present(contact?.parent_user_id);

  return {
    ...resolveSenderIdentity(message.id, from, senderBsuid, senderParentBsuid),
    senderId: from ?? senderBsuid ?? senderParentBsuid ?? '',
    senderBsuid,
    senderParentBsuid,
    senderName: present(contact?.profile?.name)?.slice(0, 200) ?? null,
    senderUsername: present(contact?.profile?.username),
  };
}

export function verifiedSenderPhone(message: {
  senderId: string;
  senderIdentityType: SenderIdentity['senderIdentityType'] | null;
  senderIdentityKey: string | null;
}) {
  if (message.senderIdentityType === null)
    return normalizeWhatsAppPhone(message.senderId);
  return message.senderIdentityType === 'phone'
    ? message.senderIdentityKey
    : null;
}
