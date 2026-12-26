import { z } from 'zod';
import { parsePhoneNumberFromString } from 'libphonenumber-js';

function printable(value: string) {
  for (const character of value) {
    const code = character.charCodeAt(0);
    if (code < 32 || (code >= 127 && code <= 159)) return false;
  }
  return true;
}

const nullableText = (length: number) =>
  z
    .string()
    .trim()
    .max(length)
    .refine(printable, 'Remove control characters')
    .transform((value) => value || null);
const phone = nullableText(32).transform((value, ctx) => {
  if (!value) return null;
  const parsed = parsePhoneNumberFromString(value, { extract: false });
  if (!parsed?.isValid() || !value.startsWith('+') || parsed.ext) {
    ctx.addIssue({
      code: 'custom',
      message: 'Enter a valid international phone number starting with +',
    });
    return z.NEVER;
  }
  return parsed.number;
});

const timezone = z
  .string()
  .trim()
  .max(100)
  .refine((value) => {
    if (!/^(?:UTC|[A-Za-z_]+(?:\/[A-Za-z0-9_+-]+)+)$/.test(value)) return false;
    try {
      new Intl.DateTimeFormat('en', { timeZone: value });
      return true;
    } catch {
      return false;
    }
  }, 'Choose a valid IANA time zone');

export const profileInput = z.strictObject({
  fullName: z
    .string()
    .trim()
    .min(2)
    .max(160)
    .refine(printable, 'Enter your full name'),
  phone,
});

export const preferenceInput = z.discriminatedUnion('section', [
  z.strictObject({
    section: z.literal('general'),
    displayName: nullableText(80),
    language: z.enum(['en-NG', 'en-GB', 'en-US']),
    timezone,
    dateFormat: z.enum(['long', 'day-first', 'month-first', 'iso']),
    timeFormat: z.enum(['12h', '24h']),
  }),
  z.strictObject({
    section: z.literal('notifications'),
    inApp: z.boolean(),
    newLeads: z.boolean(),
    whatsapp: z.boolean(),
    assignments: z.boolean(),
    followUps: z.boolean(),
  }),
  z.strictObject({
    section: z.literal('appearance'),
    theme: z.enum(['light', 'dark', 'system']),
  }),
  z.strictObject({
    section: z.literal('privacy'),
    showWorkspaceAvatar: z.boolean(),
    showSessionNetwork: z.boolean(),
  }),
]);

export const companyInput = z.strictObject({
  name: z
    .string()
    .trim()
    .min(2)
    .max(120)
    .refine(printable, 'Enter a company name'),
  email: z
    .union([z.literal(''), z.email().max(254)])
    .transform((value) => value || null),
  phone,
  address: nullableText(240),
  website: nullableText(500).refine((value) => {
    if (!value) return true;
    try {
      const url = new URL(value);
      return (
        (url.protocol === 'https:' || url.protocol === 'http:') &&
        !url.username &&
        !url.password
      );
    } catch {
      return false;
    }
  }, 'Enter an HTTP or HTTPS website without credentials'),
});

export const notificationQuery = z.strictObject({
  since: z.iso.datetime().optional(),
});

export type ProfileInput = z.output<typeof profileInput>;
export type PreferenceInput = z.output<typeof preferenceInput>;
export type CompanyInput = z.output<typeof companyInput>;
