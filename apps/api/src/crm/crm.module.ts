import { Module } from "@nestjs/common";

import { CrmService } from "./crm.service.js";

import {
  LeadsController,
} from "./leads.controller.js";

import {
  ContactsController,
} from "./contacts.controller.js";

@Module({
  controllers: [
    LeadsController,
    ContactsController,
  ],

  providers: [
    CrmService,
  ],

  exports: [
    CrmService,
  ],
})
export class CrmModule {}