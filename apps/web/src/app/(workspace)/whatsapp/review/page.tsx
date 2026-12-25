import { notFound } from "next/navigation";

import InboxReview from "@/components/whatsapp/inbox-review";
import { requireStaff } from "@/lib/auth-server";
import { WHATSAPP_REVIEW_PERMISSIONS } from "@/lib/navigation";

export default async function WhatsAppInboxReviewPage() {
  const staff = await requireStaff();
  if (
    !WHATSAPP_REVIEW_PERMISSIONS.every((permission) =>
      staff.permissions.includes(permission),
    )
  )
    notFound();
  return (
    <InboxReview
      key={staff.id}
      canCreate={staff.permissions.includes("leads:create")}
    />
  );
}
