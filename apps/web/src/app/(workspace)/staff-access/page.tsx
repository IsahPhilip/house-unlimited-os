import StaffPage from "@/components/operations/staff-page";
import { requireWorkspacePermission } from "@/lib/auth-server";

export default async function StaffAccess() {
  const staff = await requireWorkspacePermission("staff:manage");
  return <StaffPage ownId={staff.id} />;
}
