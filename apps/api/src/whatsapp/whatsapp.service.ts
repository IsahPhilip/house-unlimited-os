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
import { associationFields, WhatsAppConversationService } from "./whatsapp-conversation.service.js";
import { identifyWebhookSender } from "./whatsapp-identity.js";
import { safeDeliveryError } from "./whatsapp-api-client.js";
import { WhatsAppDeliveryService } from "./whatsapp-delivery.service.js";
import { WhatsAppOutboundService } from "./whatsapp-outbound.service.js";
import { deliveryEventSchema } from "./whatsapp.validation.js";
import { z } from "zod";

const M =
  whatsappSchema.whatsappInboundMessages;

type NewMessage =
  typeof M.$inferInsert;

@Injectable()
export class WhatsAppService {
  constructor(
    private readonly config: ConfigService,
    private readonly database: DatabaseService,
    private readonly conversations: WhatsAppConversationService,
    private readonly outbound: WhatsAppOutboundService,
    private readonly delivery: WhatsAppDeliveryService,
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
    const statuses: Parameters<WhatsAppDeliveryService["receive"]>[0][] = [];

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

        if (
          value.metadata
            ?.phone_number_id !==
          allowedPhoneNumberId
        ) {
          continue;
        }

        if (Array.isArray(value.statuses)) {
          for (const rawStatus of value.statuses) {
            const parsedStatus = deliveryEventSchema.safeParse(rawStatus);
            if (!parsedStatus.success) continue;
            const status = parsedStatus.data;
            const callback = z.uuid().safeParse(status.biz_opaque_callback_data);
            statuses.push({
              wabaId: entry.id, phoneNumberId: allowedPhoneNumberId, providerMessageId: status.id,
              status: status.status, providerTimestamp: new Date(Number(status.timestamp) * 1000),
              callbackId: callback.success ? callback.data : null, recipient: status.recipient_id,
              ...(status.status === "failed" ? safeDeliveryError(status.errors?.[0]?.code) : {}),
            });
          }
        }

        for (
          const rawMessage of value.messages ?? []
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

          const sender = identifyWebhookSender(message, value.contacts);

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

            ...sender,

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
      for (const status of statuses) await this.delivery.receive(status);
      return {
        accepted: 0,
        duplicates: 0,
      };
    }

    const compare = (left: string, right: string) => left < right ? -1 : Number(left > right);
    // Use a consistent lock order for overlapping deliveries.
    items.sort((left, right) => compare(left.providerMessageId, right.providerMessageId));

    const accepted = await this.database.db.transaction(async (tx) => {
      const inserted = await tx.insert(M)
        .values(items)
        .onConflictDoNothing({ target: [M.phoneNumberId, M.providerMessageId] })
        .returning({ ...associationFields, messageType: M.messageType, textContent: M.textContent });

      inserted.sort((left, right) =>
        compare(left.senderIdentityType ?? "", right.senderIdentityType ?? "") ||
        compare(left.senderIdentityKey ?? "", right.senderIdentityKey ?? ""));
      for (const message of inserted) {
        const identity = await this.conversations.associateMessage(tx, message);
        if (message.messageType === "text") {
          await this.outbound.recordInboundPreference(
            tx, identity.conversationId, message.id, identity.senderIdentityType, message.textContent,
          );
        }
      }
      return inserted.length;
    });

    for (const status of statuses) await this.delivery.receive(status);
    return {
      accepted,
      duplicates: items.length - accepted,
    };
  }
}
