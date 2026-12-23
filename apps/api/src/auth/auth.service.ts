import { Injectable } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";

import { DatabaseService } from "../database/database.service.js";
import { createAuth } from "./auth.factory.js";

@Injectable()
export class AuthService {
  readonly auth: ReturnType<typeof createAuth>;

  constructor(
    database: DatabaseService,
    config: ConfigService,
  ) {
    this.auth = createAuth(
      database.db,
      config.getOrThrow<string>("BETTER_AUTH_SECRET"),
      config.getOrThrow<string>("BETTER_AUTH_URL"),
      config.getOrThrow<string>("WEB_ORIGIN"),
    );
  }
}