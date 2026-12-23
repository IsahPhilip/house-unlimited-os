import {
  Controller,
  Get,
  Header,
  Post,
  Patch,
  Body,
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
  createLeadSchema,
  updateLeadSchema,
  assignLeadSchema,
  updateStatusSchema,
  createActivitySchema,
  leadQuerySchema,
  paginationSchema,
} from "./crm.validation.js";
@Controller("leads")
export class LeadsController {
  constructor(
    private readonly crm: CrmService,
  ) {}

  @RequirePermissions("leads:read:assigned")
  @Header("Cache-Control", "private, no-store")
  @Get("dashboard")
  getDashboard(
    @Req() request: StaffRequest,
  ) {
    return this.crm.getDashboard(
      request.staff!,
    );
  }

  @RequirePermissions("leads:read:assigned")
  @Get("stats")
  getStats(
    @Req() request: StaffRequest,
  ) {
    return this.crm.getStats(
      request.staff!,
    );
  }

  @RequirePermissions("leads:assign")
  @Get("assignees")
  getAssignees() {
    return this.crm.listAssignees();
  }

  @RequirePermissions("leads:read:assigned")
  @Get()
  listLeads(
    @Query() query: unknown,
    @Req() request: StaffRequest,
  ) {
    return this.crm.listLeads(
      validate(leadQuerySchema, query),
      request.staff!,
    );
  }

  @RequirePermissions("leads:create")
  @Post()
  createLead(
    @Body() body: unknown,
    @Req() request: StaffRequest,
  ) {
    return this.crm.createLead(
      validate(createLeadSchema, body),
      request.staff!,
    );
  }

  @RequirePermissions("leads:read:assigned")
  @Get(":id")
  getLead(
    @Param("id", ParseUUIDPipe)
    id: string,

    @Req() request: StaffRequest,
  ) {
    return this.crm.getLead(
      id,
      request.staff!,
    );
  }

  @RequirePermissions("leads:update:assigned")
  @Patch(":id")
  updateLead(
    @Param("id", ParseUUIDPipe)
    id: string,

    @Body() body: unknown,

    @Req() request: StaffRequest,
  ) {
    return this.crm.updateLead(
      id,
      validate(updateLeadSchema, body),
      request.staff!,
    );
  }

  @RequirePermissions("leads:assign")
  @Patch(":id/assign")
  assignLead(
    @Param("id", ParseUUIDPipe)
    id: string,

    @Body() body: unknown,

    @Req() request: StaffRequest,
  ) {
    const input = validate(
      assignLeadSchema,
      body,
    );

    return this.crm.assignLead(
      id,
      input.assignedTo,
      request.staff!,
    );
  }

  @RequirePermissions("leads:update:assigned")
  @Patch(":id/status")
  updateStatus(
    @Param("id", ParseUUIDPipe)
    id: string,

    @Body() body: unknown,

    @Req() request: StaffRequest,
  ) {
    return this.crm.updateStatus(
      id,
      validate(updateStatusSchema, body),
      request.staff!,
    );
  }

  @RequirePermissions("leads:read:assigned")
  @Get(":id/activities")
  listActivities(
    @Param("id", ParseUUIDPipe)
    id: string,

    @Query() query: unknown,

    @Req() request: StaffRequest,
  ) {
    return this.crm.listActivities(
      id,
      validate(paginationSchema, query),
      request.staff!,
    );
  }

  @RequirePermissions("leads:update:assigned")
  @Post(":id/activities")
  createActivity(
    @Param("id", ParseUUIDPipe)
    id: string,

    @Body() body: unknown,

    @Req() request: StaffRequest,
  ) {
    return this.crm.createActivity(
      id,
      validate(createActivitySchema, body),
      request.staff!,
    );
  }
}
