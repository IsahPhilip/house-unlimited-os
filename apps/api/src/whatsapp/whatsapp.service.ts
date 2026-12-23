import {
  Injectable,
  BadRequestException,
  ForbiddenException,
  NotFoundException,
} from "@nestjs/common";

import {
  ConfigService,
} from "@nestjs/config";

import {
  createHmac,
  timingSafeEqual,
} from "node:crypto";

import {
  whatsappSchema,
} from "@house-unlimited/database";

import {
  DatabaseService,
} from "../database/database.service.js";

import {
  webhookEnvelopeSchema,
  webhookValueSchema,
  inboundMessageSchema,
  mediaSchema,
} from "./whatsapp.validation.js";

const M =
  whatsappSchema.whatsappInboundMessages;

type NewMessage =
  typeof M.$inferInsert;

@Injectable()
export class WhatsAppService {
  constructor(
    private readonly config: ConfigService,
    private readonly database: DatabaseService,
  ) {}

  // ======================================
  // FEATURE ENABLEMENT
  // ======================================

  private ensureEnabled() {
    if (
      this.config.get<string>(
        "WHATSAPP_WEBHOOK_ENABLED",
      ) !== "true"
    ) {
      throw new NotFoundException();
    }
  }

  // ======================================
  // CONSTANT-TIME COMPARISON
  // ======================================

  private secureCompare(
    left: string,
    right: string,
  ) {
    const a = Buffer.from(left);

    const b = Buffer.from(right);

    if (a.length !== b.length) {
      return false;
    }

    return timingSafeEqual(a, b);
  }

  // ======================================
  // WEBHOOK VERIFICATION
  // ======================================

  verifyWebhook(
    mode: unknown,
    token: unknown,
    challenge: unknown,
  ) {
    this.ensureEnabled();

    const expectedToken =
      this.config.getOrThrow<string>(
        "WHATSAPP_WEBHOOK_VERIFY_TOKEN",
      );

    if (
      mode !== "subscribe" ||
      typeof token !== "string" ||
      typeof challenge !== "string" ||
      challenge.length > 1024 ||
      !this.secureCompare(
        token,
        expectedToken,
      )
    ) {
      throw new ForbiddenException(
        "Webhook verification failed",
      );
    }

    return challenge;
  }

  // ======================================
  // VALIDATE META SIGNATURE
  // ======================================

  private verifySignature(
    body: Buffer,
    signature: unknown,
  ) {
    if (
      typeof signature !== "string" ||
      !/^sha256=[a-fA-F0-9]{64}$/.test(
        signature,
      )
    ) {
      throw new ForbiddenException(
        "Missing or invalid webhook signature",
      );
    }

    const secret =
      this.config.getOrThrow<string>(
        "WHATSAPP_APP_SECRET",
      );

    const expected = createHmac(
      "sha256",
      secret,
    )
      .update(body)
      .digest();

    const received = Buffer.from(
      signature.slice(7),
      "hex",
    );

    if (
      expected.length !==
        received.length ||
      !timingSafeEqual(
        expected,
        received,
      )
    ) {
      throw new ForbiddenException(
        "Webhook signature verification failed",
      );
    }
  }

  // ======================================
  // PROCESS AN INCOMING WEBHOOK
  // ======================================

  async receiveWebhook(
    body: unknown,
    signature: unknown,
  ) {
    this.ensureEnabled();

    if (!Buffer.isBuffer(body)) {
      throw new BadRequestException(
        "Raw webhook body required",
      );
    }

    // Verify the exact incoming bytes
    // before parsing the JSON.

    this.verifySignature(
      body,
      signature,
    );

    let payload: unknown;

    try {
      payload = JSON.parse(
        body.toString("utf8"),
      );
    } catch {
      throw new BadRequestException(
        "Invalid webhook JSON",
      );
    }

    const parsed =
      webhookEnvelopeSchema.safeParse(
        payload,
      );

    if (!parsed.success) {
      throw new BadRequestException(
        "Invalid webhook payload",
      );
    }

    const envelope = parsed.data;

    if (
      envelope.object !==
      "whatsapp_business_account"
    ) {
      return {
        accepted: 0,
        duplicates: 0,
      };
    }

    const allowedWabaId =
      this.config.getOrThrow<string>(
        "WHATSAPP_WABA_ID",
      );

    const allowedPhoneNumberId =
      this.config.getOrThrow<string>(
        "WHATSAPP_PHONE_NUMBER_ID",
      );

    const items: NewMessage[] = [];

    // A webhook can contain multiple entries
    // and multiple messages.

    for (const entry of envelope.entry) {
      if (entry.id !== allowedWabaId) {
        continue;
      }

      for (
        const change of entry.changes
      ) {
        if (
          change.field !== "messages"
        ) {
          continue;
        }

        const parsedValue =
          webhookValueSchema.safeParse(
            change.value,
          );

        if (!parsedValue.success) {
          throw new BadRequestException(
            "Invalid WhatsApp event",
          );
        }

        const value =
          parsedValue.data;

        // Status notifications without
        // inbound messages are ignored here.

        if (!value.messages?.length) {
          continue;
        }

        if (
          value.metadata
            ?.phone_number_id !==
          allowedPhoneNumberId
        ) {
          continue;
        }

        for (
          const rawMessage of value.messages
        ) {
          const parsedMessage =
            inboundMessageSchema.safeParse(
              rawMessage,
            );

          if (!parsedMessage.success) {
            throw new BadRequestException(
              "Invalid inbound message",
            );
          }

          const message =
            parsedMessage.data;

          const contact =
            value.contacts?.find(
              (item) =>
                item.wa_id ===
                message.from,
            );

          const media =
            mediaSchema.safeParse(
              message[message.type],
            );

          const mediaData =
            media.success
              ? media.data
              : undefined;

          const textContent =
            message.text?.body ??
            message.button?.text ??
            message.interactive
              ?.button_reply?.title ??
            message.interactive
              ?.list_reply?.title ??
            mediaData?.caption ??
            null;

          items.push({
            providerMessageId:
              message.id,

            wabaId: entry.id,

            phoneNumberId:
              allowedPhoneNumberId,

            senderId:
              message.from,

            senderName:
              contact?.profile
                ?.name
                ?.slice(0, 200) ??
              null,

            messageType:
              message.type,

            textContent,

            mediaId:
              mediaData?.id ??
              null,

            referral:
              message.referral ??
              null,

            providerTimestamp:
              new Date(
                Number(
                  message.timestamp,
                ) * 1000,
              ),

            processingStatus:
              "pending",
          });
        }
      }
    }

    if (!items.length) {
      return {
        accepted: 0,
        duplicates: 0,
      };
    }

    // Persist messages before acknowledging
    // the webhook. Unique constraints
    // prevent duplicate provider IDs.

    const inserted =
      await this.database.db
        .insert(M)
        .values(items)
        .onConflictDoNothing({
          target: [
            M.phoneNumberId,
            M.providerMessageId,
          ],
        })
        .returning({
          id: M.id,
        });

    return {
      accepted: inserted.length,

      duplicates:
        items.length -
        inserted.length,
    };
  }
}