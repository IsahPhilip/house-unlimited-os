import { Module } from "@nestjs/common";
import { ConfigModule } from "@nestjs/config";
import { AuthModule } from "./auth/auth.module.js";
import { AppController } from "./app.controller.js";
import { AppService } from "./app.service.js";
import { DatabaseModule } from "./database/database.module.js";
import { HealthModule } from "./health/health.module.js";
import { validateEnv } from "./config/env.validation.js";
import { CrmModule } from "./crm/crm.module.js";
import { WhatsAppModule } from "./whatsapp/whatsapp.module.js";
import { ScheduleModule } from "@nestjs/schedule";
import { OperationsModule } from "./operations/operations.module.js";
import { AccountModule } from "./account/account.module.js";
@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: "../../.env",
      ignoreEnvFile:
        ["production", "test"].includes(process.env.NODE_ENV ?? ""),
      validate: validateEnv,
    }),
    DatabaseModule,
    HealthModule,
    AuthModule,
    CrmModule,
    WhatsAppModule,
    OperationsModule,
    AccountModule,
    ScheduleModule.forRoot(),
  ],
  controllers: [AppController],
  providers: [AppService],
})
export class AppModule {}
