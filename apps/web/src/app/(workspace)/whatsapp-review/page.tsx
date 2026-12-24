import Link from "next/link";
import { notFound } from "next/navigation";

import WhatsAppReview from "@/components/crm/whatsapp-review";
import { requireStaff } from "@/lib/auth-server";

export default async function WhatsAppReviewPage() {
  const staff = await requireStaff();

  if (!staff.permissions.includes("whatsapp:review")) notFound();

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold text-slate-900">WhatsApp Review</h1>
        <Link
          href="/leads?assignment=unassigned"
          className="font-semibold text-teal-800 hover:underline"
        >
          View unassigned leads
        </Link>
      </div>
      <WhatsAppReview />
    </div>
  );
}
