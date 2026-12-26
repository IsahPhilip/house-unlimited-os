import { validateOutboundEnv } from "../whatsapp/whatsapp-outbound.config.js";

export function validateEnv(
  config: Record<string, unknown>,
) {
  const databaseUrl = config.DATABASE_URL;
  const port = Number(config.PORT ?? 4000);
  const webOrigin =
    config.WEB_ORIGIN ?? "http://localhost:3000";

  if (
    typeof databaseUrl !== "string" ||
    !/^postgres(ql)?:\/\//.test(databaseUrl)
  ) {
    throw new Error(
      "DATABASE_URL is missing or invalid",
    );
  }

  if (
    !Number.isInteger(port) ||
    port < 1 ||
    port > 65535
  ) {
    throw new Error("PORT is invalid");
  }

  if (
    typeof config.BETTER_AUTH_SECRET !== "string" ||
    config.BETTER_AUTH_SECRET.length < 32
  ) {
    throw new Error("BETTER_AUTH_SECRET is missing or invalid");
  }

  if (
    typeof config.BETTER_AUTH_URL !== "string" ||
    !config.BETTER_AUTH_URL
  ) {
    throw new Error("BETTER_AUTH_URL is missing");
  }

  const whatsappEnabled =
    config.WHATSAPP_WEBHOOK_ENABLED ?? "false";
  const whatsappProcessorEnabled =
    config.WHATSAPP_PROCESSOR_ENABLED ?? "false";

  if (
    whatsappEnabled !== "true" &&
    whatsappEnabled !== "false"
  ) {
    throw new Error(
      "WHATSAPP_WEBHOOK_ENABLED must be true or false",
    );
  }

  if (
    whatsappProcessorEnabled !== "true" &&
    whatsappProcessorEnabled !== "false"
  ) {
    throw new Error("WHATSAPP_PROCESSOR_ENABLED must be true or false");
  }

  if (
    whatsappProcessorEnabled === "true" &&
    whatsappEnabled !== "true"
  ) {
    throw new Error("WhatsApp processing requires the webhook to be enabled");
  }

  if (whatsappEnabled === "true") {
    const appSecret =
      config.WHATSAPP_APP_SECRET;

    const verifyToken =
      config.WHATSAPP_WEBHOOK_VERIFY_TOKEN;

    const wabaId =
      config.WHATSAPP_WABA_ID;

    const phoneNumberId =
      config.WHATSAPP_PHONE_NUMBER_ID;

    if (
      typeof appSecret !== "string" ||
      appSecret.length < 16
    ) {
      throw new Error(
        "WHATSAPP_APP_SECRET is missing or invalid",
      );
    }

    if (
      typeof verifyToken !== "string" ||
      verifyToken.length < 24
    ) {
      throw new Error(
        "WHATSAPP_WEBHOOK_VERIFY_TOKEN is missing or invalid",
      );
    }

    if (
      typeof wabaId !== "string" ||
      !/^\d+$/.test(wabaId)
    ) {
      throw new Error(
        "WHATSAPP_WABA_ID is invalid",
      );
    }

    if (
      typeof phoneNumberId !== "string" ||
      !/^\d+$/.test(phoneNumberId)
    ) {
      throw new Error(
        "WHATSAPP_PHONE_NUMBER_ID is invalid",
      );
    }
  }

  return {
    ...config,
    ...validateOutboundEnv(config),
    PORT: port,
    WEB_ORIGIN: webOrigin,
  };
}
