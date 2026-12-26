import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
  UseFilters,
} from '@nestjs/common';
import { z } from 'zod';

import {
  RequireAnyPermission,
  RequirePermissions,
} from '../auth/access/access.decorators.js';
import type { StaffRequest } from '../auth/access/access.guard.js';
import { validate } from '../crm/crm.validation.js';
import { WhatsAppInboxDatabaseFilter } from './whatsapp-inbox-database.filter.js';
import { WhatsAppOutboundService } from './whatsapp-outbound.service.js';

const id = z.uuid().transform((value) => value.toLowerCase());
const lead = z.strictObject({ leadId: id });
const send = lead.extend({
  text: z
    .string()
    .trim()
    .min(1)
    .max(4096)
    .refine((text) => !text.includes('\0'), 'Invalid message text'),
  idempotencyKey: id,
});
const automation = lead.extend({
  state: z.enum(['paused', 'human_handover']),
  reason: z
    .string()
    .trim()
    .min(1)
    .max(200)
    .refine((reason) => !reason.includes('\0'), 'Invalid reason'),
});

@Controller('whatsapp')
@UseFilters(WhatsAppInboxDatabaseFilter)
export class WhatsAppOutboundController {
  constructor(private readonly outbound: WhatsAppOutboundService) {}

  @Get('conversations/:id/messaging-eligibility')
  @RequireAnyPermission('leads:update:assigned', 'leads:update:all')
  eligibility(
    @Req() request: StaffRequest,
    @Param('id', ParseUUIDPipe) conversationId: string,
    @Query() query: unknown,
  ) {
    return this.outbound.eligibilityFor(
      request.staff!,
      conversationId,
      validate(lead, query).leadId,
    );
  }

  @Post('conversations/:id/messages')
  @HttpCode(202)
  @RequireAnyPermission('leads:update:assigned', 'leads:update:all')
  queue(
    @Req() request: StaffRequest,
    @Param('id', ParseUUIDPipe) conversationId: string,
    @Body() body: unknown,
  ) {
    return this.outbound.queue(
      request.staff!,
      conversationId,
      validate(send, body),
    );
  }

  @Get('outbound-messages/:id')
  @RequireAnyPermission('leads:read:assigned', 'leads:read:all')
  status(
    @Req() request: StaffRequest,
    @Param('id', ParseUUIDPipe) messageId: string,
  ) {
    return this.outbound.status(request.staff!, messageId);
  }

  @Post('conversations/:id/opt-out')
  @HttpCode(200)
  @RequireAnyPermission('leads:update:assigned', 'leads:update:all')
  optOut(
    @Req() request: StaffRequest,
    @Param('id', ParseUUIDPipe) conversationId: string,
    @Body() body: unknown,
  ) {
    return this.outbound.optOut(
      request.staff!,
      conversationId,
      validate(lead, body).leadId,
    );
  }

  @Get('conversations/:id/automation')
  @RequirePermissions('whatsapp:review', 'leads:read:all', 'leads:update:all')
  automationState(@Req() request: StaffRequest, @Param('id', ParseUUIDPipe) conversationId: string, @Query() query: unknown) {
    return this.outbound.automationState(request.staff!, conversationId, validate(lead, query).leadId);
  }

  @Patch('conversations/:id/automation')
  @RequirePermissions('whatsapp:review', 'leads:read:all', 'leads:update:all')
  automation(
    @Req() request: StaffRequest,
    @Param('id', ParseUUIDPipe) conversationId: string,
    @Body() body: unknown,
  ) {
    const input = validate(automation, body);
    return this.outbound.setAutomationState(
      request.staff!,
      conversationId,
      input.leadId,
      input.state,
      input.reason,
    );
  }
}
