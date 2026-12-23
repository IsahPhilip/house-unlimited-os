import { Module } from "@nestjs/common";
import { APP_GUARD } from "@nestjs/core";

import { AuthService } from "./auth.service.js";
import { StaffController } from "./staff.controller.js";
import { AccessGuard } from "./access/access.guard.js";

@Module({
  controllers: [
    StaffController,
  ],

  providers: [
    AuthService,
    {
      provide: APP_GUARD,
      useClass: AccessGuard,
    },
  ],

  exports: [
    AuthService,
  ],
})
export class AuthModule {}