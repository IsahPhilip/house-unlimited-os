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
} from '@nestjs/common';
import { z } from 'zod';

import { RequirePermissions } from '../auth/access/access.decorators.js';
import type { StaffRequest } from '../auth/access/access.guard.js';
import { paginationSchema, validate } from '../crm/crm.validation.js';
import { WhatsAppProcessorService } from './whatsapp-processor.service.js';

const reviewSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('retry') }).strict(),
  z.object({ action: z.literal('dismiss') }).strict(),
  z.object({ action: z.literal('link'), leadId: z.uuid() }).strict(),
]);

@Controller('whatsapp-review')
@RequirePermissions('whatsapp:review')
export class WhatsAppReviewController {
  constructor(private readonly processor: WhatsAppProcessorService) {}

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
    await this.processor.reviewMessage(
      id,
      request.staff!.id,
      validate(reviewSchema, body),
    );
  }
}
