import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Req,
  UseFilters,
} from '@nestjs/common';
import { z } from 'zod';

import { RequirePermissions } from '../auth/access/access.decorators.js';
import type { StaffRequest } from '../auth/access/access.guard.js';
import { paginationSchema, validate } from '../crm/crm.validation.js';
import { WhatsAppProcessorService } from './whatsapp-processor.service.js';
import { WhatsAppInboxReviewService } from './whatsapp-inbox-review.service.js';
import {
  resolveReviewInput,
  reviewQuery,
} from './whatsapp-inbox.validation.js';
import { WhatsAppInboxDatabaseFilter } from './whatsapp-inbox-database.filter.js';

const reviewSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('retry') }).strict(),
  z.object({ action: z.literal('dismiss') }).strict(),
  z.object({ action: z.literal('link'), leadId: z.uuid() }).strict(),
]);

@Controller('whatsapp-review')
@UseFilters(WhatsAppInboxDatabaseFilter)
@RequirePermissions('whatsapp:review', 'leads:read:all', 'leads:update:all')
export class WhatsAppReviewController {
  constructor(
    private readonly processor: WhatsAppProcessorService,
    private readonly inboxReview: WhatsAppInboxReviewService,
  ) {}

  @Get()
  @Header('Cache-Control', 'private, no-store')
  list(@Query() query: unknown) {
    const { page, limit } = validate(paginationSchema, query);
    return this.processor.listReviewMessages(page, limit);
  }

  @Post(':id')
  @HttpCode(204)
  async review(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: unknown,
    @Req() request: StaffRequest,
  ) {
    const decision = validate(reviewSchema, body);
    if (decision.action === 'link') {
      await this.inboxReview.resolve(request.staff!, id, {
        ...decision,
        note: 'Linked from WhatsApp Review.',
      });
    } else {
      await this.processor.reviewMessage(id, request.staff!.id, decision);
    }
  }
}

@Controller('whatsapp/review')
@UseFilters(WhatsAppInboxDatabaseFilter)
@RequirePermissions('whatsapp:review', 'leads:read:all', 'leads:update:all')
export class WhatsAppInboxReviewController {
  constructor(private readonly review: WhatsAppInboxReviewService) {}

  @Get()
  list(@Req() request: StaffRequest, @Query() query: unknown) {
    return this.review.list(request.staff!, validate(reviewQuery, query));
  }

  @Get(':id')
  detail(@Req() request: StaffRequest, @Param('id', ParseUUIDPipe) id: string) {
    return this.review.detail(request.staff!, id);
  }

  @Post(':id/resolve')
  @HttpCode(200)
  resolve(
    @Req() request: StaffRequest,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: unknown,
  ) {
    return this.review.resolve(
      request.staff!,
      id,
      validate(resolveReviewInput, body),
    );
  }
}
