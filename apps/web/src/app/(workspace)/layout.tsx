import type { ReactNode } from "react";

import WorkspaceShell from "@/components/layout/workspace-shell";

import { requireStaff } from "@/lib/auth-server";
import { getWorkspaceAccount } from "@/lib/account-server";
import { defaultAccountPreferences } from "@/lib/account";
import { WorkspacePreferencesProvider } from "@/components/account/workspace-preferences";

import {
  getVisibleNavigation,
} from "@/lib/navigation";

export default async function WorkspaceLayout({
  children,
}: {
  children: ReactNode;
}) {
  const staff = await requireStaff();
  const account = await getWorkspaceAccount();

  const navigation = getVisibleNavigation(
    staff.permissions,
  );

  return (
    <WorkspacePreferencesProvider key={staff.id} initial={account ?? {
      preferences: defaultAccountPreferences, fullName: staff.name, avatarVersion: null, companyName: "House Unlimited",
    }}>
    <WorkspaceShell
      staff={{
        name: staff.name,
        email: staff.email,
        roles: staff.roles,
      }}
      items={navigation}
    >
      {children}
    </WorkspaceShell>
    </WorkspacePreferencesProvider>
  );
}
