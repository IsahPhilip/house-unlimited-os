import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
  UseFilters,
} from '@nestjs/common';

import { RequireAnyPermission } from '../auth/access/access.decorators.js';
import type { StaffRequest } from '../auth/access/access.guard.js';
import { paginationSchema, validate } from '../crm/crm.validation.js';
import { WhatsAppInboxService } from './whatsapp-inbox.service.js';
import {
  conversationQuery,
  inboxNoteInput,
  markReadInput,
  messageQuery,
  messageSyncQuery,
  unreadQuery,
} from './whatsapp-inbox.validation.js';
import { WhatsAppInboxDatabaseFilter } from './whatsapp-inbox-database.filter.js';

@Controller('whatsapp/conversations')
@UseFilters(WhatsAppInboxDatabaseFilter)
@RequireAnyPermission('leads:read:assigned', 'leads:read:all')
export class WhatsAppInboxController {
  constructor(private readonly inbox: WhatsAppInboxService) {}

  @Get()
  list(@Req() request: StaffRequest, @Query() query: unknown) {
    return this.inbox.listConversations(
      request.staff!,
      validate(conversationQuery, query),
    );
  }

  @Get('unread-count')
  unread(@Req() request: StaffRequest, @Query() query: unknown) {
    return this.inbox.getUnreadCounts(
      request.staff!,
      validate(unreadQuery, query),
    );
  }

  @Get(':id')
  detail(@Req() request: StaffRequest, @Param('id', ParseUUIDPipe) id: string) {
    return this.inbox.getConversation(request.staff!, id);
  }

  @Get(':id/messages')
  messages(
    @Req() request: StaffRequest,
    @Param('id', ParseUUIDPipe) id: string,
    @Query() query: unknown,
  ) {
    return this.inbox.listMessages(
      request.staff!,
      id,
      validate(messageQuery, query),
    );
  }

  @Get(':id/messages/sync')
  syncMessages(
    @Req() request: StaffRequest,
    @Param('id', ParseUUIDPipe) id: string,
    @Query() query: unknown,
  ) {
    return this.inbox.syncMessages(
      request.staff!,
      id,
      validate(messageSyncQuery, query),
    );
  }

  @Patch(':id/read')
  markRead(
    @Req() request: StaffRequest,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: unknown,
  ) {
    const { messageIds } = validate(markReadInput, body);
    return this.inbox.markRead(request.staff!, id, messageIds);
  }

  @Get(':id/notes')
  notes(
    @Req() request: StaffRequest,
    @Param('id', ParseUUIDPipe) id: string,
    @Query() query: unknown,
  ) {
    return this.inbox.listNotes(
      request.staff!,
      id,
      validate(paginationSchema, query),
    );
  }

  @Post(':id/notes')
  @RequireAnyPermission('leads:update:assigned', 'leads:update:all')
  createNote(
    @Req() request: StaffRequest,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: unknown,
  ) {
    return this.inbox.createNote(
      request.staff!,
      id,
      validate(inboxNoteInput, body),
    );
  }
}
