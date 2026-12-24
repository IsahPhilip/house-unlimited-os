import ReportsPage from "@/components/operations/reports-page";
import { requireWorkspacePermission } from "@/lib/auth-server";
import { watDate } from "@/lib/operations";

export default async function Reports() {
  await requireWorkspacePermission("reports:read");
  const now = new Date();
  return (
    <ReportsPage
      initialFrom={watDate(new Date(now.getTime() - 29 * 86_400_000))}
      initialTo={watDate(now)}
    />
  );
}
