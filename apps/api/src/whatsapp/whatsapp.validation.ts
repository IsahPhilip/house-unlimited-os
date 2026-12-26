import { z } from "zod";

const senderField = z.string().max(255).nullish();

export const webhookEnvelopeSchema =
  z.object({
    object: z.string(),

    entry: z.array(
      z.object({
        id: z
          .string()
          .min(1)
          .max(100),

        changes: z.array(
          z.object({
            field: z.string(),
            value: z.unknown(),
          }),
        ),
      }),
    ),
  });

export const webhookValueSchema =
  z.object({
    messaging_product:
      z.string().optional(),

    metadata: z
      .object({
        phone_number_id:
          z.string(),
      })
      .optional(),

    contacts: z
      .array(
        z.object({
          wa_id: senderField,
          user_id: senderField,
          parent_user_id: senderField,

          profile: z
            .object({
              name:
                z.string().optional(),
              username: senderField,
            })
            .optional(),
        }),
      )
      .optional(),

    messages: z
      .array(z.unknown())
      .optional(),
    statuses: z.unknown().optional(),
  });

export const deliveryEventSchema = z.object({
  id: z.string().min(1).max(512).regex(/^wamid\.[A-Za-z0-9_.=+/-]+$/),
  status: z.enum(['sent', 'delivered', 'read', 'failed']),
  timestamp: z.string().regex(/^\d{1,11}$/),
  recipient_id: z.string().max(255).optional(),
  biz_opaque_callback_data: z.string().max(512).optional(),
  errors: z.array(z.object({ code: z.number().int().positive().max(9999999) })).optional(),
});

const referralSchema = z.object({
  source_url:
    z.string().optional(),

  source_id:
    z.string().optional(),

  source_type:
    z.string().optional(),

  headline:
    z.string().optional(),

  body:
    z.string().optional(),

  ctwa_clid:
    z.string().optional(),
});

export const inboundMessageSchema =
  z
    .object({
      from: senderField,
      from_user_id: senderField,
      from_parent_user_id: senderField,

      id: z
        .string()
        .min(1)
        .max(512),

      timestamp: z
        .string()
        .regex(/^\d{1,11}$/),

      type: z
        .string()
        .min(1)
        .max(50),

      text: z
        .object({
          body: z.string(),
        })
        .optional(),

      button: z
        .object({
          text:
            z.string().optional(),
        })
        .optional(),

      interactive: z
        .object({
          button_reply: z
            .object({
              title:
                z.string().optional(),
            })
            .optional(),

          list_reply: z
            .object({
              title:
                z.string().optional(),
            })
            .optional(),
        })
        .optional(),

      referral:
        referralSchema.optional(),
    })
    .passthrough();

export const mediaSchema = z.object({
  id: z
    .string()
    .max(255)
    .optional(),

  caption:
    z.string().optional(),
});
