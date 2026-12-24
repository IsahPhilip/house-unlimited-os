import Link from "next/link";
import { notFound } from "next/navigation";

import { ArrowLeft } from "lucide-react";

import {
  requireStaff,
} from "@/lib/auth-server";

import LeadForm from "@/components/crm/lead-form";

export default async function NewLeadPage() {
  const staff = await requireStaff();

  if (
    !staff.permissions.includes(
      "leads:create",
    )
  ) {
    notFound();
  }

  return (
    <div className="mx-auto max-w-4xl space-y-6">

      <Link
        href="/leads"
        className="inline-flex items-center gap-2 text-sm font-medium text-[#005555]"
      >
        <ArrowLeft size={16} />
        Back to leads
      </Link>

      <div>
        <h1 className="text-2xl font-bold">
          Add lead
        </h1>

        <p className="mt-2 text-sm text-gray-500">
          Record a new property enquiry.
        </p>
      </div>

      <LeadForm />

    </div>
  );
}