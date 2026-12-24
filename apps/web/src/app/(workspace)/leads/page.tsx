import { notFound } from "next/navigation";

import {
  requireStaff,
} from "@/lib/auth-server";

import LeadsList from "@/components/crm/leads-list";

export default async function LeadsPage({
  searchParams,
}: {
  searchParams: Promise<{ assignment?: string | string[] }>;
}) {
  const staff = await requireStaff();

  const canRead =
    staff.permissions.includes(
      "leads:read:assigned",
    ) ||
    staff.permissions.includes(
      "leads:read:all",
    );

  if (!canRead) {
    notFound();
  }

  const { assignment } = await searchParams;
  const initialAssignment =
    assignment === "unassigned" && staff.permissions.includes("leads:read:all")
      ? "unassigned"
      : "all";

  return (
    <LeadsList
      key={initialAssignment}
      initialAssignment={initialAssignment}
      canCreate={staff.permissions.includes(
        "leads:create",
      )}
    />
  );
}
