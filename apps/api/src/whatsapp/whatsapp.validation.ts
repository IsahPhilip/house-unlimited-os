import { z } from "zod";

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
          wa_id:
            z.string().optional(),

          profile: z
            .object({
              name:
                z.string().optional(),
            })
            .optional(),
        }),
      )
      .optional(),

    messages: z
      .array(z.unknown())
      .optional(),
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
      from: z
        .string()
        .min(1)
        .max(255),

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