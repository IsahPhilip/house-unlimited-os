import { BadRequestException } from "@nestjs/common";
import { z } from "zod";
import { parsePhoneNumberFromString } from "libphonenumber-js";

import { crmSchema } from "@house-unlimited/database";

const {
  leadStatusEnum,
  leadSourceEnum,
  contactChannelEnum,
  propertyTypeEnum,
  leadPriorityEnum,
} = crmSchema;

// ========================================
// CONTACT VALIDATION
// ========================================

const phoneSchema = z
  .string()
  .trim()
  .max(40)
  .transform((value, context) => {
    const phone = parsePhoneNumberFromString(
      value,
      "NG",
    );

    if (!phone || !phone.isValid()) {
      context.addIssue({
        code: "custom",
        message: "Invalid phone number",
      });

      return z.NEVER;
    }

    return phone.number.toString();
  });

export const contactSchema = z
  .object({
    fullName: z
      .string()
      .trim()
      .min(1)
      .max(200)
      .optional(),

    phone: phoneSchema.optional(),

    email: z
      .string()
      .trim()
      .email()
      .max(320)
      .transform((value) =>
        value.toLowerCase(),
      )
      .optional(),
  })
  .strict()
  .refine(
    (value) =>
      Boolean(value.phone || value.email),
    {
      message:
        "A phone number or email address is required",
    },
  );

// ========================================
// LEAD VALIDATION
// ========================================

const budgetSchema = z
  .string()
  .regex(
    /^\d{1,16}(\.\d{1,2})?$/,
    "Enter a valid amount in NGN",
  )
  .nullable()
  .optional();

const leadFields = {
  source: z
    .enum(leadSourceEnum.enumValues)
    .optional(),

  channel: z
    .enum(contactChannelEnum.enumValues)
    .optional(),

  priority: z
    .enum(leadPriorityEnum.enumValues)
    .optional(),

  propertyType: z
    .enum(propertyTypeEnum.enumValues)
    .nullable()
    .optional(),

  propertyInterest: z
    .string()
    .trim()
    .min(1)
    .max(255)
    .nullable()
    .optional(),

  preferredLocation: z
    .string()
    .trim()
    .min(1)
    .max(255)
    .nullable()
    .optional(),

  budgetMinNgn: budgetSchema,

  budgetMaxNgn: budgetSchema,

  campaignName: z
    .string()
    .trim()
    .min(1)
    .max(255)
    .nullable()
    .optional(),

  nextFollowUpAt: z
    .string()
    .datetime({ offset: true })
    .transform((value) => new Date(value))
    .nullable()
    .optional(),
};

export const createLeadSchema = z
  .object({
    contact: contactSchema,

    ...leadFields,

    initialNote: z
      .string()
      .trim()
      .min(1)
      .max(4000)
      .optional(),
  })
  .strict();

export const updateLeadSchema = z
  .object(leadFields)
  .strict()
  .refine(
    (value) =>
      Object.keys(value).length > 0,
    {
      message:
        "At least one field must be updated",
    },
  );

export const assignLeadSchema = z
  .object({
    assignedTo: z
      .string()
      .trim()
      .min(1)
      .max(200)
      .nullable(),
  })
  .strict();

export const updateStatusSchema = z
  .object({
    status: z.enum(
      leadStatusEnum.enumValues,
    ),
  })
  .strict();

export const createActivitySchema = z
  .object({
    type: z.enum([
      "note",
      "phone_call",
      "whatsapp_message",
      "email",
      "meeting",
      "site_inspection",
      "follow_up",
    ]),

    description: z
      .string()
      .trim()
      .min(1)
      .max(4000),
  })
  .strict();

// ========================================
// PAGINATION AND FILTERS
// ========================================

export const paginationSchema = z
  .object({
    page: z.coerce
      .number()
      .int()
      .min(1)
      .max(100000)
      .default(1),

    limit: z.coerce
      .number()
      .int()
      .min(1)
      .max(100)
      .default(20),
  })
  .strict();

export const contactQuerySchema =
  paginationSchema.extend({
    q: z
      .string()
      .trim()
      .max(100)
      .optional(),
  });

export const leadQuerySchema =
  contactQuerySchema.extend({
    status: z
      .enum(leadStatusEnum.enumValues)
      .optional(),

    source: z
      .enum(leadSourceEnum.enumValues)
      .optional(),

    priority: z
      .enum(leadPriorityEnum.enumValues)
      .optional(),

    assignment: z
      .enum([
        "all",
        "mine",
        "unassigned",
      ])
      .default("all"),
  });

// ========================================
// REQUEST VALIDATOR
// ========================================

export function validate<
  T extends z.ZodType,
>(
  schema: T,
  value: unknown,
): z.output<T> {
  const result = schema.safeParse(value);

  if (!result.success) {
    throw new BadRequestException({
      message: "Invalid request",

      errors: result.error.issues.map(
        (issue) => ({
          field: issue.path.join("."),
          message: issue.message,
        }),
      ),
    });
  }

  return result.data;
}

// ========================================
// INFERRED TYPES
// ========================================

export type CreateLeadInput =
  z.infer<typeof createLeadSchema>;

export type UpdateLeadInput =
  z.infer<typeof updateLeadSchema>;

export type LeadQuery =
  z.infer<typeof leadQuerySchema>;

export type ContactQuery =
  z.infer<typeof contactQuerySchema>;

export type Pagination =
  z.infer<typeof paginationSchema>;

export type CreateActivityInput =
  z.infer<typeof createActivitySchema>;

export type UpdateStatusInput =
  z.infer<typeof updateStatusSchema>;