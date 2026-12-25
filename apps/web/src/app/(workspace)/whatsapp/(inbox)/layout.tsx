import type { ReactNode } from "react";

import InboxWorkspace from "@/components/whatsapp/inbox-workspace";
import { requireWorkspacePermission } from "@/lib/auth-server";
import { WHATSAPP_INBOX_PERMISSIONS } from "@/lib/navigation";

export default async function InboxLayout({
  children,
}: {
  children: ReactNode;
}) {
  const staff = await requireWorkspacePermission(...WHATSAPP_INBOX_PERMISSIONS);
  return (
    <InboxWorkspace
      key={staff.id}
      staffId={staff.id}
      permissions={staff.permissions}
    >
      {children}
    </InboxWorkspace>
  );
}
