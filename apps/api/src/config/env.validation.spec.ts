import { randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';

import { validateEnv } from './env.validation.js';

const baseConfig = {
  DATABASE_URL: 'postgres://127.0.0.1/test',
  BETTER_AUTH_URL: 'http://localhost:4000',
  BETTER_AUTH_SECRET: randomBytes(32).toString('hex'),
};

describe('WhatsApp processor configuration', () => {
  it('rejects invalid feature flag values', () => {
    expect(() =>
      validateEnv({
        ...baseConfig,
        WHATSAPP_PROCESSOR_ENABLED: 'yes',
      }),
    ).toThrow('WHATSAPP_PROCESSOR_ENABLED must be true or false');
  });

  it('requires the webhook when the processor is enabled', () => {
    expect(() =>
      validateEnv({
        ...baseConfig,
        WHATSAPP_PROCESSOR_ENABLED: 'true',
      }),
    ).toThrow('WhatsApp processing requires the webhook to be enabled');
  });
});
