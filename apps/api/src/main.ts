import { NestFactory } from "@nestjs/core";
import { ConfigService } from "@nestjs/config";
import { toNodeHandler } from "better-auth/node";
import express from "express";

import { AppModule } from "./app.module.js";
import { AuthService } from "./auth/auth.service.js";

async function bootstrap() {
  const app = await NestFactory.create(AppModule, {
    bodyParser: false,
  });

  const config = app.get(ConfigService);
  const authService = app.get(AuthService);

  app.enableCors({
    origin: config.getOrThrow<string>("WEB_ORIGIN"),
    credentials: true,
  });

  const expressApp =
    app.getHttpAdapter().getInstance() as express.Express;

  expressApp.all(
    /^\/api\/auth(?:\/.*)?$/,
    toNodeHandler(authService.auth),
  );

  // Preserve the original body
  // for WhatsApp signature validation.

  expressApp.use(
    "/webhooks/whatsapp",

    express.raw({
      type: "application/json",
      limit: "1mb",
      inflate: false,
    }),
  );

  // Normal JSON parsing for
  // the remaining business APIs.

  app.use(express.json());

  app.use(
    express.urlencoded({
      extended: true,
    }),
  );

  app.enableShutdownHooks();

  const port = config.getOrThrow<number>("PORT");

  await app.listen(port);

  console.log(
    `House Unlimited API running on port ${port}`,
  );
}

void bootstrap();