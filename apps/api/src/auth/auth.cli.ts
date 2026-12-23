import { config } from "dotenv";
import { createDatabase } from "@house-unlimited/database";
import { createAuth } from "./auth.factory.js";

config({
  path: "../../.env",
});

const databaseUrl = process.env.DATABASE_URL;
const secret = process.env.BETTER_AUTH_SECRET;
const baseURL = process.env.BETTER_AUTH_URL;
const webOrigin = process.env.WEB_ORIGIN;

if (!databaseUrl || !secret || !baseURL || !webOrigin) {
  throw new Error("Missing authentication environment variables");
}

const { db } = createDatabase(databaseUrl);

export const auth = createAuth(
  db,
  secret,
  baseURL,
  webOrigin,
);