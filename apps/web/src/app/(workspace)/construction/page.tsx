import ConstructionPage from "@/components/operations/construction-page";
import { requireWorkspacePermission } from "@/lib/auth-server";

export default async function Construction() {
  const { permissions } = await requireWorkspacePermission(
    "construction:manage",
    "construction:report",
  );
  return (
    <ConstructionPage
      canManage={permissions.includes("construction:manage")}
      canReport={permissions.includes("construction:report")}
    />
  );
}
