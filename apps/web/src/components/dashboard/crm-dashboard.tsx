import Link from "next/link";

import {
  UsersRound,
  UserPlus,
  Target,
  BadgeCheck,
  Clock,
  ArrowUpRight,
} from "lucide-react";

import {
  STATUSES,
  label,
} from "@/lib/crm";
import { defaultAccountPreferences, workspaceFormatters } from "@/lib/account";
import type { AccountPreferences } from "@/lib/account";

import type {
  CrmDashboardData,
} from "@/lib/crm";

import {
  StatusBadge,
} from "@/components/crm/crm-ui";

const panelClass =
  "rounded-xl border border-gray-200 bg-white p-5 sm:p-6";

function ProgressBar({
  value,
  total,
}: {
  value: number;
  total: number;
}) {
  const percentage =
    total > 0
      ? Math.min(
          100,
          (value / total) * 100,
        )
      : 0;

  return (
    <div
      className="h-2 overflow-hidden rounded-full bg-[#005555]/10"
      role="progressbar"
      aria-valuenow={value}
      aria-valuemin={0}
      aria-valuemax={Math.max(total, 1)}
      aria-label={`${value} of ${total} leads`}
    >
      <div
        className="h-full rounded-full bg-[#005555]"
        style={{
          width: `${percentage}%`,
        }}
      />
    </div>
  );
}

export default function CrmDashboard({
  data,
  preferences = defaultAccountPreferences,
}: {
  data: CrmDashboardData;
  preferences?: AccountPreferences;
}) {
  const { dateTime: formatDate } = workspaceFormatters(preferences);
  const {
    summary,
    byStatus,
    followUps,
    management,
  } = data;

  const metrics = [
    {
      title: "Total leads",
      value: summary.total,
      icon: UsersRound,
    },
    {
      title: "New enquiries",
      value: byStatus.new,
      icon: UserPlus,
    },
    {
      title: "Qualified leads",
      value: byStatus.qualified,
      icon: Target,
    },
    {
      title: "Converted leads",
      value: byStatus.converted,
      icon: BadgeCheck,
    },
  ];

  return (
    <div className="space-y-6">

      <div className="flex flex-wrap items-center justify-between gap-3">

        <p className="text-sm text-gray-500">
          {data.scope === "all"
            ? "All accessible company leads"
            : "Your assigned leads"}
        </p>

        <Link
          href="/leads"
          className="inline-flex items-center gap-1 text-sm font-medium text-[#005555] hover:underline"
        >
          View leads
          <ArrowUpRight size={16} />
        </Link>

      </div>

      {/* Primary CRM metrics */}

      <section className="grid grid-cols-2 gap-4 xl:grid-cols-4">

        {metrics.map((metric) => {
          const Icon = metric.icon;

          return (
            <article
              key={metric.title}
              className={panelClass}
            >

              <div className="flex items-start justify-between gap-2">

                <p className="text-sm text-gray-500">
                  {metric.title}
                </p>

                <div className="rounded-lg bg-[#005555]/10 p-2 text-[#005555]">
                  <Icon size={19} />
                </div>

              </div>

              <p className="mt-4 text-3xl font-semibold tracking-tight text-[#005555]">
                {metric.value.toLocaleString()}
              </p>

            </article>
          );
        })}

      </section>

      {/* Operational summary */}

      <section className="grid gap-4 sm:grid-cols-3">

        {[
          {
            title: "Received today",
            value:
              summary.receivedToday,
          },
          {
            title: "Assigned leads",
            value: summary.assigned,
          },
          {
            title: "Unassigned leads",
            value: summary.unassigned,
          },
        ].map((metric) => (

          <article
            key={metric.title}
            className={panelClass}
          >
            <p className="text-sm text-gray-500">
              {metric.title}
            </p>

            <p className="mt-3 text-2xl font-semibold">
              {metric.value.toLocaleString()}
            </p>
          </article>

        ))}

      </section>

      <div className="grid items-start gap-6 xl:grid-cols-[1fr_1.35fr]">

        {/* Lead status breakdown */}

        <section className={panelClass}>

          <h2 className="font-semibold">
            Lead status breakdown
          </h2>

          <p className="mt-1 text-xs text-gray-500">
            Current status of accessible leads.
          </p>

          <div className="mt-6 space-y-5">

            {STATUSES.map((status) => (

              <div
                key={status}
                className="space-y-2"
              >

                <div className="flex items-center justify-between text-sm">

                  <span>
                    {label(status)}
                  </span>

                  <span className="font-medium">
                    {byStatus[status].toLocaleString()}
                  </span>

                </div>

                <ProgressBar
                  value={byStatus[status]}
                  total={summary.total}
                />

              </div>

            ))}

          </div>

        </section>

        {/* Follow-up queue */}

        <section className={panelClass}>

          <h2 className="flex items-center gap-2 font-semibold">
            <Clock
              size={19}
              className="text-[#005555]"
            />

            Follow-ups requiring attention
          </h2>

          <div className="mt-5 grid grid-cols-2 gap-3">

            <div className="rounded-lg bg-red-50 p-4">

              <p className="text-xs text-red-700">
                Overdue
              </p>

              <p className="mt-2 text-2xl font-semibold text-[#D80000]">
                {summary.overdue}
              </p>

            </div>

            <div className="rounded-lg bg-[#005555]/5 p-4">

              <p className="text-xs text-gray-600">
                Remaining today
              </p>

              <p className="mt-2 text-2xl font-semibold text-[#005555]">
                {summary.dueToday}
              </p>

            </div>

          </div>

          <div className="mt-5 divide-y divide-gray-100">

            {followUps.length === 0 ? (

              <div className="py-8 text-center text-sm text-gray-500">
                No outstanding follow-ups
                for today.
              </div>

            ) : (

              followUps.map((item) => (

                <Link
                  key={item.id}
                  href={`/leads/${item.id}`}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-md py-4 hover:bg-gray-50"
                >

                  <div className="min-w-0 flex-1">

                    <p className="text-sm font-medium text-[#005555]">
                      {item.contactName ||
                        "Unnamed contact"}
                    </p>

                    <p className="mt-1 text-xs text-gray-500">
                      {item.propertyInterest ||
                        "No property specified"}
                    </p>

                    <p className="mt-1 text-xs text-gray-500">
                      {item.assigneeName ||
                        "Unassigned"}
                      {" · "}
                      {formatDate(
                        item.nextFollowUpAt,
                      )}
                      {" "}{preferences.timezone}
                    </p>

                  </div>

                  <div className="space-y-2 text-right">

                    <span
                      className={`inline-flex rounded-full px-2.5 py-1 text-xs font-medium ${
                        item.dueState ===
                        "overdue"
                          ? "bg-red-50 text-red-700"
                          : "bg-amber-50 text-amber-700"
                      }`}
                    >
                      {item.dueState ===
                      "overdue"
                        ? "Overdue"
                        : "Today"}
                    </span>

                    <div>
                      <StatusBadge
                        status={item.status}
                      />
                    </div>

                  </div>

                </Link>

              ))

            )}

          </div>

          {summary.overdue +
            summary.dueToday >
            followUps.length && (
              <p className="mt-4 text-xs text-gray-500">
                Showing the first{" "}
                {followUps.length} of{" "}
                {summary.overdue +
                  summary.dueToday}{" "}
                outstanding follow-ups.
              </p>
            )}

        </section>

      </div>

      {/* Management reporting */}

      {management && (

        <div className="grid items-start gap-6 2xl:grid-cols-2">

          {/* Marketing source report */}

          <section className={panelClass}>

            <h2 className="font-semibold">
              Marketing lead sources
            </h2>

            <p className="mt-1 text-xs text-gray-500">
              Current lead outcomes by acquisition source.
            </p>

            {management.sources.length ? (

              <div className="mt-6 space-y-6">

                {management.sources.map(
                  (source) => (

                    <div
                      key={source.source}
                      className="space-y-2"
                    >

                      <div className="flex items-center justify-between gap-3">

                        <span className="text-sm font-medium">
                          {label(
                            source.source,
                          )}
                        </span>

                        <span className="text-sm font-semibold">
                          {source.total}
                        </span>

                      </div>

                      <ProgressBar
                        value={source.total}
                        total={summary.total}
                      />

                      <div className="flex flex-wrap gap-4 text-xs text-gray-500">

                        <span>
                          {source.qualified} qualified
                        </span>

                        <span>
                          {source.converted} converted
                        </span>

                      </div>

                    </div>

                  ),
                )}

              </div>

            ) : (

              <p className="mt-6 text-sm text-gray-500">
                No marketing source data yet.
              </p>

            )}

          </section>

          {/* Staff distribution report */}

          <section className={panelClass}>

            <h2 className="font-semibold">
              Sales team distribution
            </h2>

            <p className="mt-1 text-xs text-gray-500">
              Current assignments and follow-up workload.
            </p>

            {management.staff.length ? (

              <div className="mt-5 overflow-x-auto">

                <table className="w-full min-w-[480px] text-left text-sm">

                  <thead className="border-b border-gray-200 text-xs text-gray-500">

                    <tr>
                      <th className="py-3">Staff</th>

                      <th className="px-2 py-3">
                        Total
                      </th>

                      <th className="px-2 py-3">
                        Active
                      </th>

                      <th className="px-2 py-3">
                        Overdue
                      </th>

                      <th className="px-2 py-3">
                        Converted
                      </th>
                    </tr>

                  </thead>

                  <tbody className="divide-y divide-gray-100">

                    {management.staff.map(
                      (staff) => (

                        <tr
                          key={
                            staff.staffId ??
                            "unassigned"
                          }
                        >

                          <td className="py-4 pr-4 font-medium">
                            {staff.name ||
                              "Unassigned"}
                          </td>

                          <td className="px-2 py-4">
                            {staff.total}
                          </td>

                          <td className="px-2 py-4">
                            {staff.active}
                          </td>

                          <td
                            className={`px-2 py-4 ${
                              staff.overdue > 0
                                ? "font-medium text-red-600"
                                : ""
                            }`}
                          >
                            {staff.overdue}
                          </td>

                          <td className="px-2 py-4">
                            {staff.converted}
                          </td>

                        </tr>

                      ),
                    )}

                  </tbody>

                </table>

              </div>

            ) : (

              <p className="mt-6 text-sm text-gray-500">
                No lead assignments yet.
              </p>

            )}

          </section>

        </div>

      )}

      <p className="text-xs text-gray-500">
        CRM data as of{" "}
        {formatDate(data.asOf)} {preferences.timezone}.
      </p>

    </div>
  );
}
