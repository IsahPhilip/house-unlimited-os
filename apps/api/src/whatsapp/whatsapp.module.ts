import { Module } from "@nestjs/common";

import { WhatsAppController } from "./whatsapp.controller.js";
import { WhatsAppService } from "./whatsapp.service.js";
import { WhatsAppProcessorService } from "./whatsapp-processor.service.js";
import { WhatsAppReviewController } from "./whatsapp-review.controller.js";

@Module({
  controllers: [WhatsAppController, WhatsAppReviewController],
  providers: [
    WhatsAppService,
    WhatsAppProcessorService,
  ],
  exports: [WhatsAppService],
})
export class WhatsAppModule {}
