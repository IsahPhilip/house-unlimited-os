import { describe, expect, it } from 'vitest';

import {
  identifyWebhookSender,
  resolveSenderIdentity,
} from './whatsapp-identity.js';

describe('WhatsApp sender identities', () => {
  it('treats regular and parent BSUIDs as opaque identifiers', () => {
    expect(
      resolveSenderIdentity('message', null, 'US.Valid123', 'US.ENT.Parent123'),
    ).toEqual({
      senderIdentityType: 'bsuid',
      senderIdentityKey: 'US.Valid123',
    });
    expect(
      resolveSenderIdentity('message', null, null, 'US.ENT.Parent123'),
    ).toEqual({
      senderIdentityType: 'bsuid',
      senderIdentityKey: 'US.ENT.Parent123',
    });
    expect(resolveSenderIdentity('message', null, '12025550100')).toEqual({
      senderIdentityType: 'unresolved',
      senderIdentityKey: 'message',
    });
  });

  it('keeps conflicting contact metadata out of the sender record', () => {
    const result = identifyWebhookSender(
      {
        id: 'message',
        timestamp: '1750000000',
        type: 'text',
        from: '12025550100',
        from_user_id: 'US.Signed123',
      },
      [
        {
          wa_id: '12025550100',
          user_id: 'US.Unmatched123',
          profile: { name: 'Other person' },
        },
        {
          wa_id: '12025550101',
          user_id: 'US.Signed123',
          profile: { name: 'Other phone' },
        },
      ],
    );
    expect(result).toMatchObject({
      senderIdentityType: 'phone',
      senderIdentityKey: '+12025550100',
      senderBsuid: 'US.Signed123',
      senderName: null,
    });
  });
});
