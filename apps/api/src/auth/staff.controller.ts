import {
  Controller,
  Get,
  Req,
} from "@nestjs/common";

import {
  Authenticated,
  RequirePermissions,
} from "./access/access.decorators.js";

import type {
  StaffRequest,
} from "./access/access.guard.js";

@Controller("staff")
export class StaffController {
  @Authenticated()
  @Get("me")
  getProfile(
    @Req() request: StaffRequest,
  ) {
    return request.staff;
  }

  @RequirePermissions("staff:manage")
  @Get("access/admin")
  checkAdminAccess() {
    return {
      access: "granted",
      permission: "staff:manage",
    };
  }

  @RequirePermissions("leads:read:assigned")
  @Get("access/leads")
  checkLeadAccess() {
    return {
      access: "granted",
      permission: "leads:read:assigned",
    };
  }

  @RequirePermissions("finance:verify")
  @Get("access/finance")
  checkFinanceAccess() {
    return {
      access: "granted",
      permission: "finance:verify",
    };
  }
}