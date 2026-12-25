import { Module } from '@nestjs/common';

import { WhatsAppController } from './whatsapp.controller.js';
import { WhatsAppService } from './whatsapp.service.js';
import { WhatsAppProcessorService } from './whatsapp-processor.service.js';
import {
  WhatsAppInboxReviewController,
  WhatsAppReviewController,
} from './whatsapp-review.controller.js';
import { WhatsAppConversationService } from './whatsapp-conversation.service.js';
import { CrmModule } from '../crm/crm.module.js';
import { WhatsAppInboxController } from './whatsapp-inbox.controller.js';
import { WhatsAppInboxService } from './whatsapp-inbox.service.js';
import { WhatsAppInboxReviewService } from './whatsapp-inbox-review.service.js';

@Module({
  imports: [CrmModule],
  controllers: [
    WhatsAppController,
    WhatsAppReviewController,
    WhatsAppInboxController,
    WhatsAppInboxReviewController,
  ],
  providers: [
    WhatsAppService,
    WhatsAppProcessorService,
    WhatsAppConversationService,
    WhatsAppInboxService,
    WhatsAppInboxReviewService,
  ],
  exports: [WhatsAppService],
})
export class WhatsAppModule {}
