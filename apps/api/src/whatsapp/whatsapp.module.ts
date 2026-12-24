import { Module } from "@nestjs/common";

import { WhatsAppController } from "./whatsapp.controller.js";
import { WhatsAppService } from "./whatsapp.service.js";
import { WhatsAppProcessorService } from "./whatsapp-processor.service.js";

@Module({
  controllers: [WhatsAppController],
  providers: [
    WhatsAppService,
    WhatsAppProcessorService,
  ],
  exports: [WhatsAppService],
})
export class WhatsAppModule {}