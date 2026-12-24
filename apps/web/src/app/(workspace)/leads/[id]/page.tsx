import {
  notFound,
} from "next/navigation";

import {
  requireStaff,
} from "@/lib/auth-server";

import {
  getServerLead,
} from "@/lib/crm-server";

import LeadDetail from "@/components/crm/lead-detail";

type Props = {
  params: Promise<{
    id: string;
  }>;
};

export default async function LeadPage({
  params,
}: Props) {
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

  const { id } = await params;

  const record = await getServerLead(id);

  return (
    <LeadDetail
      key={id}
      initial={record}
      staffId={staff.id}
      permissions={staff.permissions}
    />
  );
}