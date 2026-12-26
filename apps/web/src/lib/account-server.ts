import "server-only";
import { cache } from "react";
import { headers } from "next/headers";
import { accountPath } from "./account";
import type { WorkspaceAccount } from "./account";

export const getWorkspaceAccount = cache(
  async (): Promise<WorkspaceAccount | null> => {
    const cookie = (await headers()).get("cookie");
    if (!cookie) return null;
    const api = process.env.API_INTERNAL_URL || "http://localhost:4000";
    try {
      const response = await fetch(
        `${api.replace(/\/$/, "")}${accountPath}/workspace`,
        {
          headers: { Cookie: cookie, Accept: "application/json" },
          cache: "no-store",
        },
      );
      return response.ok ? ((await response.json()) as WorkspaceAccount) : null;
    } catch {
      return null;
    }
  },
);
