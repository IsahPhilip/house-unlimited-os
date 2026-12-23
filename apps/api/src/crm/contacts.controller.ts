import {
  Controller,
  Get,
  Query,
  Param,
  Req,
  ParseUUIDPipe,
} from "@nestjs/common";

import {
  RequirePermissions,
} from "../auth/access/access.decorators.js";

import type {
  StaffRequest,
} from "../auth/access/access.guard.js";

import {
  CrmService,
} from "./crm.service.js";

import {
  validate,
  contactQuerySchema,
} from "./crm.validation.js";

@Controller("contacts")
export class ContactsController {
  constructor(
    private readonly crm: CrmService,
  ) {}

  @RequirePermissions("leads:read:assigned")
  @Get()
  listContacts(
    @Query() query: unknown,
    @Req() request: StaffRequest,
  ) {
    return this.crm.listContacts(
      validate(
        contactQuerySchema,
        query,
      ),
      request.staff!,
    );
  }

  @RequirePermissions("leads:read:assigned")
  @Get(":id")
  getContact(
    @Param("id", ParseUUIDPipe)
    id: string,

    @Req() request: StaffRequest,
  ) {
    return this.crm.getContact(
      id,
      request.staff!,
    );
  }
}