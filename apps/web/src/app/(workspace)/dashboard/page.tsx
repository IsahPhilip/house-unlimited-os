import Link from "next/link";

import {
  ArrowUpRight,
  Building2,
} from "lucide-react";

import {
  requireStaff,
} from "@/lib/auth-server";

import {
  getServerCrmDashboard,
} from "@/lib/crm-server";

import {
  getVisibleNavigation,
  formatRole,
} from "@/lib/navigation";

import CrmDashboard from "@/components/dashboard/crm-dashboard";

import RefreshDashboard from "@/components/dashboard/refresh-dashboard";

import {
  ErrorMessage,
} from "@/components/crm/crm-ui";

export default async function DashboardPage() {
  const staff = await requireStaff();

  const canReadCrm =
    staff.permissions.includes(
      "leads:read:assigned",
    ) ||
    staff.permissions.includes(
      "leads:read:all",
    );

  const result = canReadCrm
    ? await getServerCrmDashboard()
    : null;

  const modules =
    getVisibleNavigation(
      staff.permissions,
    ).filter(
      (item) =>
        item.href !== "/dashboard" &&
        item.href !== "/profile",
    );

  const firstName = staff.name
    .trim()
    .split(/\s+/)[0];

  return (
    <div className="space-y-8">

      {/* Dashboard heading */}

      <section className="flex flex-wrap items-center justify-between gap-4">

        <div>

          <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">
            Welcome, {firstName}.
          </h1>

          <p className="mt-2 text-sm text-gray-500">
            {staff.roles
              .map(formatRole)
              .join(" · ")}
          </p>

        </div>

        {canReadCrm && (
          <RefreshDashboard />
        )}

      </section>

      {/* CRM dashboard */}

      {canReadCrm && (

        <section className="space-y-4">

          <h2 className="text-xl font-semibold">
            CRM performance
          </h2>

          {result?.data && (
            <CrmDashboard
              data={result.data}
            />
          )}

          {result?.error && (
            <ErrorMessage
              message={result.error}
            />
          )}

        </section>

      )}

      {/* Authorized business modules */}

      <section className="space-y-4">

        <h2 className="text-xl font-semibold">
          Your workspace
        </h2>

        {modules.length ? (

          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">

            {modules.map((module) => (

              <Link
                key={module.href}
                href={module.href}
                className="group rounded-xl border border-gray-200 bg-white p-5 transition hover:border-[#005555]/40 hover:shadow-sm"
              >

                <div className="flex items-center justify-between">

                  <div className="rounded-lg bg-[#005555]/10 p-3 text-[#005555]">

                    <Building2 size={21} />

                  </div>

                  <ArrowUpRight
                    size={18}
                    className="text-gray-400 group-hover:text-[#005555]"
                  />

                </div>

                <h3 className="mt-4 font-semibold">
                  {module.title}
                </h3>

                <p className="mt-2 text-sm leading-relaxed text-gray-500">
                  {module.description}
                </p>

                {module.status ===
                  "planned" && (

                  <p className="mt-4 text-xs text-gray-500">
                    Setup pending
                  </p>

                )}

              </Link>

            ))}

          </div>

        ) : (

          <div className="rounded-xl border border-dashed border-gray-300 bg-white p-6">

            <p className="text-sm text-gray-500">
              No business modules have
              been assigned to your account.
              Contact your administrator
              for access.
            </p>

          </div>

        )}

      </section>

    </div>
  );
}