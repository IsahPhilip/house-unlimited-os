import "server-only";

import { cache } from "react";
import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";

export type StaffProfile = {
  id: string;
  name: string;
  email: string;
  roles: string[];
  permissions: string[];
};

const apiUrl =
  process.env.API_INTERNAL_URL ||
  "http://localhost:4000";

export const getCurrentStaff = cache(
  async (): Promise<StaffProfile | null> => {
    const requestHeaders = await headers();

    const cookie = requestHeaders.get("cookie");

    if (!cookie) {
      return null;
    }

    const response = await fetch(
      `${apiUrl}/staff/me`,
      {
        method: "GET",

        headers: {
          Cookie: cookie,
          Accept: "application/json",
        },

        cache: "no-store",
      },
    );

    if (
      response.status === 401 ||
      response.status === 403
    ) {
      return null;
    }

    if (!response.ok) {
      throw new Error(
        "Unable to verify staff session",
      );
    }

    return (await response.json()) as StaffProfile;
  },
);

export async function requireStaff() {
  const staff = await getCurrentStaff();

  if (!staff) {
    redirect("/login");
  }

  return staff;
}

export async function requireWorkspacePermission(...permissions: string[]) {
  const staff = await requireStaff();
  if (!permissions.some((permission) => staff.permissions.includes(permission))) {
    notFound();
  }
  return staff;
}
