import EmployeesPage from "@/components/operations/employees-page";
import { requireWorkspacePermission } from "@/lib/auth-server";

export default async function Employees() {
  await requireWorkspacePermission("hr:manage");
  return <EmployeesPage />;
}
