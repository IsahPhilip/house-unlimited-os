import { betterAuth } from "better-auth";
import { admin } from "better-auth/plugins";
import { drizzleAdapter } from "@better-auth/drizzle-adapter";

import {
  accessControl,
  authRoles,
} from "./access/permissions.js";

import {
  createDatabase,
  schema,
} from "@house-unlimited/database";

type Database = ReturnType<typeof createDatabase>["db"];

export function createAuth(
  db: Database,
  secret: string,
  baseURL: string,
  webOrigin: string,
) {
  return betterAuth({
    appName: "House Unlimited Real Estate OS",

    secret,

    baseURL,

    basePath: "/api/auth",

    trustedOrigins: [webOrigin],

    database: drizzleAdapter(db, {
      provider: "pg",
      schema,
    }),

    emailAndPassword: {
      enabled: true,
      disableSignUp: true,
      minPasswordLength: 12,
    },

    session: {
        expiresIn: 60 * 60 * 24 * 7,
        updateAge: 60 * 60 * 24,

        cookieCache: {
            enabled: false,
        },
    },

    plugins: [
        admin({
            ac: accessControl,
            roles: authRoles,
            defaultRole: "user",
            adminRoles: ["admin"],
        }),
    ],
  });
}