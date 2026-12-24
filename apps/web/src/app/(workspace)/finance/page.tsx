import FinancePage from "@/components/operations/finance-page";
import { requireWorkspacePermission } from "@/lib/auth-server";

export default async function Finance() {
  const { permissions } = await requireWorkspacePermission(
    "finance:record",
    "finance:verify",
  );
  return (
    <FinancePage
      canRecord={permissions.includes("finance:record")}
      canReview={permissions.includes("finance:verify")}
    />
  );
}
