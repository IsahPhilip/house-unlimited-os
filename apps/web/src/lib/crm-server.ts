import "server-only";

import { headers } from "next/headers";

import {
  notFound,
  redirect,
} from "next/navigation";

import type {
  LeadRecord,
} from "./crm";

import type {
  CrmDashboardData,
} from "./crm";

export async function getServerCrmDashboard(): Promise<{
  data?: CrmDashboardData;
  error?: string;
}> {
  const requestHeaders = await headers();

  const cookie =
    requestHeaders.get("cookie");

  if (!cookie) {
    redirect("/login");
  }

  let response: Response;

  try {
    response = await fetch(
      `${apiUrl}/leads/dashboard`,
      {
        headers: {
          Cookie: cookie,
          Accept: "application/json",
        },

        cache: "no-store",
      },
    );
  } catch {
    return {
      error:
        "Unable to connect to the CRM service.",
    };
  }

  if (response.status === 401) {
    redirect("/login");
  }

  if (response.status === 403) {
    return {
      error:
        "You do not have access to CRM reporting.",
    };
  }

  if (!response.ok) {
    return {
      error:
        "Unable to retrieve CRM performance data.",
    };
  }

  try {
    const data =
      await response.json();

    return {
      data,
    };
  } catch {
    return {
      error:
        "The CRM service returned an invalid response.",
    };
  }
}

const apiUrl =
  process.env.API_INTERNAL_URL ||
  "http://localhost:4000";

export async function getServerLead(
  id: string,
): Promise<LeadRecord> {
  if (
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
      id,
    )
  ) {
    notFound();
  }

  const requestHeaders = await headers();

  const cookie =
    requestHeaders.get("cookie");

  if (!cookie) {
    redirect("/login");
  }

  const response = await fetch(
    `${apiUrl}/leads/${encodeURIComponent(id)}`,
    {
      headers: {
        Cookie: cookie,
        Accept: "application/json",
      },
      cache: "no-store",
    },
  );

  if (response.status === 401) {
    redirect("/login");
  }

  if (
    response.status === 403 ||
    response.status === 404
  ) {
    notFound();
  }

  if (!response.ok) {
    throw new Error(
      "Unable to retrieve lead",
    );
  }

  return response.json();
}