import { NestFactory } from "@nestjs/core";
import { ConfigService } from "@nestjs/config";
import { AppModule } from "./app.module.js";
import { configureHttp } from "./config/http.js";

async function bootstrap() {
  const app = await NestFactory.create(AppModule, {
    bodyParser: false,
  });

  configureHttp(app);
  app.enableShutdownHooks();
  const config = app.get(ConfigService);

  const port = config.getOrThrow<number>("PORT");

  await app.listen(port);

  console.log(
    `House Unlimited API running on port ${port}`,
  );
}

void bootstrap();
