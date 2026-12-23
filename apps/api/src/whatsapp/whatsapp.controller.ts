import {
  Controller,
  Get,
  Post,
  Query,
  Body,
  Headers,
  Header,
  HttpCode,
} from "@nestjs/common";

import {
  Public,
} from "../auth/access/access.decorators.js";

import {
  WhatsAppService,
} from "./whatsapp.service.js";

@Controller("webhooks/whatsapp")
export class WhatsAppController {
  constructor(
    private readonly whatsapp:
      WhatsAppService,
  ) {}

  // ======================================
  // META WEBHOOK VERIFICATION
  // ======================================

  @Public()
  @Header(
    "Cache-Control",
    "no-store",
  )
  @Header(
    "Content-Type",
    "text/plain",
  )
  @Get()
  verify(
    @Query("hub.mode")
    mode: unknown,

    @Query("hub.verify_token")
    token: unknown,

    @Query("hub.challenge")
    challenge: unknown,
  ) {
    return this.whatsapp.verifyWebhook(
      mode,
      token,
      challenge,
    );
  }

  // ======================================
  // INCOMING MESSAGES
  // ======================================

  @Public()
  @HttpCode(200)
  @Header(
    "Cache-Control",
    "no-store",
  )
  @Post()
  receive(
    @Body()
    body: unknown,

    @Headers("x-hub-signature-256")
    signature: unknown,
  ) {
    return this.whatsapp.receiveWebhook(
      body,
      signature,
    );
  }
}