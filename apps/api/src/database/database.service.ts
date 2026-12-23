import { Injectable } from "@nestjs/common";
import type { OnApplicationShutdown } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";

import {
  createDatabase,
  sql,
} from "@house-unlimited/database";

@Injectable()
export class DatabaseService
  implements OnApplicationShutdown
{
  private readonly connection: ReturnType<
    typeof createDatabase
  >;

  constructor(config: ConfigService) {
    this.connection = createDatabase(
      config.getOrThrow<string>("DATABASE_URL"),
    );
  }

  get db() {
    return this.connection.db;
  }

  async checkConnection() {
    await this.db.execute(sql`SELECT 1`);
    return true;
  }

  async onApplicationShutdown() {
    await this.connection.pool.end();
  }
}