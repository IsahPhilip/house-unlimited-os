import Link from "next/link";
import { notFound } from "next/navigation";

import {
  Building2,
  ArrowLeft,
} from "lucide-react";

import {
  requireStaff,
} from "@/lib/auth-server";

import {
  getVisibleNavigation,
} from "@/lib/navigation";

type ModulePageProps = {
  params: Promise<{
    module: string;
  }>;
};

export default async function ModulePage({
  params,
}: ModulePageProps) {
  const staff = await requireStaff();

  const { module: slug } = await params;

  const items = getVisibleNavigation(
    staff.permissions,
  );

  const selectedModule = items.find(
    (item) =>
      item.href === `/${slug}` &&
      item.status === "planned",
  );

  if (!selectedModule) {
    notFound();
  }

  return (
    <div className="space-y-6">

      <section>
        <h1 className="text-2xl font-bold tracking-tight">
          {selectedModule.title}
        </h1>

        <p className="mt-2 text-sm text-gray-500">
          {selectedModule.description}
        </p>
      </section>

      <section className="flex min-h-[340px] flex-col items-center justify-center rounded-xl border border-gray-200 bg-white p-8 text-center">

        <div className="rounded-2xl bg-[#005555]/10 p-5 text-[#005555]">
          <Building2 size={36} />
        </div>

        <h2 className="mt-6 text-xl font-semibold">
          Module setup pending
        </h2>

        <p className="mt-3 max-w-md text-sm leading-relaxed text-gray-500">
          This section will become operational
          when its business features have been
          implemented and connected to the database.
        </p>

        <Link
          href="/dashboard"
          className="mt-6 inline-flex items-center gap-2 rounded-lg bg-[#005555] px-5 py-3 text-sm font-medium text-white hover:bg-[#004444]"
        >
          <ArrowLeft size={16} />
          Return to dashboard
        </Link>

      </section>

    </div>
  );
}