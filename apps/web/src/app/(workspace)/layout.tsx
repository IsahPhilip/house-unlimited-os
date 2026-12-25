import type { ReactNode } from "react";

import WorkspaceShell from "@/components/layout/workspace-shell";

import { requireStaff } from "@/lib/auth-server";

import {
  getVisibleNavigation,
} from "@/lib/navigation";

export default async function WorkspaceLayout({
  children,
}: {
  children: ReactNode;
}) {
  const staff = await requireStaff();

  const navigation = getVisibleNavigation(
    staff.permissions,
  );

  return (
    <WorkspaceShell
      key={staff.id}
      staff={{
        name: staff.name,
        email: staff.email,
        roles: staff.roles,
      }}
      items={navigation}
    >
      {children}
    </WorkspaceShell>
  );
}
