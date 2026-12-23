import {
  Controller,
  Get,
  ServiceUnavailableException,
} from "@nestjs/common";
import { Public } from "../auth/access/access.decorators.js";
import { DatabaseService } from "../database/database.service.js";

@Controller("health")
export class HealthController {
  constructor(
    private readonly database: DatabaseService,
  ) {}
    @Public()
  @Get()
  getHealth() {
    return {
      status: "ok",
      service: "House Unlimited Real Estate OS",
      timestamp: new Date().toISOString(),
      uptime: process.uptime(),
    };
  }

    @Public()
    @Get("db")
    async getDatabaseHealth() {
        try {
        await this.database.checkConnection();

        return {
            status: "ok",
            database: "connected",
            provider: "Neon PostgreSQL",
        };
        } catch {
        throw new ServiceUnavailableException({
            status: "error",
            database: "unavailable",
        });
        }
    }
}