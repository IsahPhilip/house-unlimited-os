import { config } from "dotenv";

config({ path: "../../.env" });
import { defineConfig } from "drizzle-kit";

export default defineConfig({
  schema: [
    "./src/schema.ts",
    "./src/crm-schema.ts",
    "./src/whatsapp-schema.ts",
    "./src/operations-schema.ts",
  ],
  out: "./drizzle",
  dialect: "postgresql",
  dbCredentials: {
    url: process.env.DATABASE_URL_DIRECT!,
  },
  strict: true,
  verbose: true,
});
