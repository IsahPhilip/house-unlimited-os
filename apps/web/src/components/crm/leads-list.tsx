"use client";

import { useWorkspacePreferences } from "@/components/account/workspace-preferences";

import {
  useState,
  useEffect,
} from "react";

import type {
  FormEvent,
} from "react";

import Link from "next/link";

import {
  Plus,
  Search,
  ArrowLeft,
  ArrowRight,
  RefreshCw,
} from "lucide-react";

import {
  crmRequest,
  STATUSES,
  SOURCES,
  PRIORITIES,
  label,
  formatMoney,
} from "@/lib/crm";

import type {
  LeadRecord,
  LeadStats,
  Paginated,
} from "@/lib/crm";

import {
  inputClass,
  primaryButton,
  secondaryButton,
  StatusBadge,
  ErrorMessage,
} from "./crm-ui";

type Result = {
  key: string;
  leads?: Paginated<LeadRecord>;
  stats?: LeadStats;
  error?: string;
};

export default function LeadsList({
  canCreate,
  initialAssignment,
}: {
  canCreate: boolean;
  initialAssignment: "all" | "unassigned";
}) {
  const { format: { dateTime: formatDate } } = useWorkspacePreferences();
  const [draft, setDraft] = useState("");
  const [q, setQ] = useState("");

  const [status, setStatus] = useState("");
  const [source, setSource] = useState("");
  const [priority, setPriority] = useState("");

  const [assignment, setAssignment] =
    useState<string>(initialAssignment);

  const [page, setPage] = useState(1);

  const [revision, setRevision] =
    useState(0);

  const [result, setResult] =
    useState<Result | null>(null);

  const params = new URLSearchParams({
    page: String(page),
    limit: "20",
    assignment,
  });

  if (q) params.set("q", q);
  if (status) params.set("status", status);
  if (source) params.set("source", source);
  if (priority) params.set("priority", priority);

  const query = params.toString();

  const key = `${query}:${revision}`;

  useEffect(() => {
    const controller =
      new AbortController();

    async function load() {
      try {
        const [leads, stats] =
          await Promise.all([
            crmRequest<
              Paginated<LeadRecord>
            >(`/leads?${query}`, {
              signal: controller.signal,
            }),

            crmRequest<LeadStats>(
              "/leads/stats",
              {
                signal:
                  controller.signal,
              },
            ),
          ]);

        if (!controller.signal.aborted) {
          setResult({
            key,
            leads,
            stats,
          });
        }
      } catch (error) {
        if (controller.signal.aborted) {
          return;
        }

        setResult({
          key,

          error:
            error instanceof Error
              ? error.message
              : "Unable to load leads.",
        });
      }
    }

    void load();

    return () => controller.abort();
  }, [query, key]);

  const current =
    result?.key === key
      ? result
      : null;

  const loading = !current;

  const data = current?.leads;
  const stats = current?.stats;

  const metrics = [
    {
      title: "Total leads",
      value: stats?.total,
    },
    {
      title: "New enquiries",
      value: stats?.byStatus.new,
    },
    {
      title: "Qualified",
      value: stats?.byStatus.qualified,
    },
    {
      title: "Converted",
      value: stats?.byStatus.converted,
    },
  ];

  function search(
    event: FormEvent<HTMLFormElement>,
  ) {
    event.preventDefault();

    setPage(1);
    setQ(draft.trim());
  }

  function resetFilters() {
    setDraft("");
    setQ("");
    setStatus("");
    setSource("");
    setPriority("");
    setAssignment("all");
    setPage(1);
  }

  return (
    <div className="space-y-6">

      <div className="flex flex-wrap items-center justify-between gap-4">

        <div>
          <h1 className="text-2xl font-bold tracking-tight">
            Leads
          </h1>

          <p className="mt-1 text-sm text-gray-500">
            Manage property enquiries and customer relationships.
          </p>
        </div>

        {canCreate && (
          <Link
            href="/leads/new"
            className={primaryButton}
          >
            <Plus size={18} />
            Add lead
          </Link>
        )}

      </div>

      {/* Statistics */}

      <section className="grid grid-cols-2 gap-4 xl:grid-cols-4">

        {metrics.map((metric) => (
          <div
            key={metric.title}
            className="rounded-xl border border-gray-200 bg-white p-5"
          >
            <p className="text-sm text-gray-500">
              {metric.title}
            </p>

            <p className="mt-3 text-3xl font-semibold text-[#005555]">
              {metric.value ?? "—"}
            </p>
          </div>
        ))}

      </section>

      {/* Filters */}

      <section className="space-y-4 rounded-xl border border-gray-200 bg-white p-4 sm:p-5">

        <form
          onSubmit={search}
          className="flex gap-2"
        >
          <div className="relative flex-1">
            <Search
              size={18}
              className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400"
            />

            <input
              value={draft}
              maxLength={100}
              onChange={(event) =>
                setDraft(event.target.value)
              }
              placeholder="Search name, phone, email or property..."
              aria-label="Search leads"
              className={`${inputClass} pl-10`}
            />
          </div>

          <button className={secondaryButton}>
            Search
          </button>
        </form>

        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">

          <select
            aria-label="Filter by status"
            className={inputClass}
            value={status}
            onChange={(event) => {
              setStatus(event.target.value);
              setPage(1);
            }}
          >
            <option value="">
              All statuses
            </option>

            {STATUSES.map((item) => (
              <option
                key={item}
                value={item}
              >
                {label(item)}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by source"
            className={inputClass}
            value={source}
            onChange={(event) => {
              setSource(event.target.value);
              setPage(1);
            }}
          >
            <option value="">
              All sources
            </option>

            {SOURCES.map((item) => (
              <option
                key={item}
                value={item}
              >
                {label(item)}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by priority"
            className={inputClass}
            value={priority}
            onChange={(event) => {
              setPriority(
                event.target.value,
              );
              setPage(1);
            }}
          >
            <option value="">
              All priorities
            </option>

            {PRIORITIES.map((item) => (
              <option
                key={item}
                value={item}
              >
                {label(item)}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by assignment"
            className={inputClass}
            value={assignment}
            onChange={(event) => {
              setAssignment(
                event.target.value,
              );
              setPage(1);
            }}
          >
            <option value="all">
              All accessible leads
            </option>

            <option value="mine">
              My leads
            </option>

            <option value="unassigned">
              Unassigned
            </option>
          </select>

          <button
            type="button"
            className={secondaryButton}
            onClick={resetFilters}
          >
            Reset filters
          </button>

        </div>
      </section>

      <ErrorMessage
        message={current?.error ?? ""}
      />

      {current?.error && (
        <button
          className={secondaryButton}
          onClick={() =>
            setRevision((value) => value + 1)
          }
        >
          <RefreshCw size={16} />
          Retry
        </button>
      )}

      {/* Leads table */}

      <section className="overflow-hidden rounded-xl border border-gray-200 bg-white">

        <div className="flex items-center justify-between border-b border-gray-100 px-5 py-4">

          <p className="text-sm font-semibold">
            {data?.total ?? 0} leads
          </p>

          <button
            aria-label="Refresh leads"
            className="rounded-md p-2 hover:bg-gray-100"
            onClick={() =>
              setRevision((value) => value + 1)
            }
          >
            <RefreshCw size={17} />
          </button>

        </div>

        {loading ? (

          <div className="p-12 text-center text-sm text-gray-500">
            Loading leads...
          </div>

        ) : data?.items.length ? (

          <div className="overflow-x-auto">

            <table className="w-full min-w-[1000px] text-left text-sm">

              <thead className="bg-gray-50 text-xs font-medium text-gray-500">

                <tr>
                  {[
                    "Contact",
                    "Property interest",
                    "Source",
                    "Status",
                    "Budget",
                    "Assigned to",
                    "Follow-up",
                  ].map((heading) => (
                    <th
                      key={heading}
                      className="whitespace-nowrap px-5 py-4"
                    >
                      {heading}
                    </th>
                  ))}
                </tr>

              </thead>

              <tbody className="divide-y divide-gray-100">

                {data.items.map(
                  ({
                    lead,
                    contact,
                    assigneeName,
                  }) => (
                    <tr
                      key={lead.id}
                      className="hover:bg-[#005555]/[0.025]"
                    >

                      <td className="px-5 py-4">

                        <Link
                          href={`/leads/${lead.id}`}
                          className="font-semibold text-[#005555] hover:underline"
                        >
                          {contact.fullName ||
                            "Unnamed contact"}
                        </Link>

                        <p className="mt-1 text-xs text-gray-500">
                          {contact.phoneE164 ||
                            contact.email}
                        </p>

                      </td>

                      <td className="px-5 py-4">

                        <p>
                          {lead.propertyInterest ||
                            "—"}
                        </p>

                        <p className="mt-1 text-xs text-gray-500">
                          {lead.preferredLocation}
                        </p>

                      </td>

                      <td className="px-5 py-4">
                        {label(lead.source)}
                      </td>

                      <td className="px-5 py-4">
                        <StatusBadge
                          status={lead.status}
                        />

                        <p className="mt-2 text-xs text-gray-500">
                          {label(lead.priority)}
                          {" "}priority
                        </p>
                      </td>

                      <td className="px-5 py-4 whitespace-nowrap">

                        <p>
                          {formatMoney(
                            lead.budgetMinNgn ??
                              lead.budgetMaxNgn,
                          )}
                        </p>

                        {lead.budgetMinNgn &&
                          lead.budgetMaxNgn && (
                            <p className="mt-1 text-xs text-gray-500">
                              to{" "}
                              {formatMoney(
                                lead.budgetMaxNgn,
                              )}
                            </p>
                          )}

                      </td>

                      <td className="px-5 py-4">
                        {assigneeName ||
                          "Unassigned"}
                      </td>

                      <td className="px-5 py-4 whitespace-nowrap text-gray-500">
                        {formatDate(
                          lead.nextFollowUpAt,
                        )}
                      </td>

                    </tr>
                  ),
                )}

              </tbody>
            </table>

          </div>

        ) : !current?.error ? (

          <div className="p-12 text-center">

            <h3 className="font-medium">
              No leads found
            </h3>

            <p className="mt-2 text-sm text-gray-500">
              Create a lead or adjust your filters.
            </p>

          </div>

        ) : null}

        {data && (

          <div className="flex flex-wrap items-center justify-between gap-4 border-t border-gray-100 px-5 py-4">

            <p className="text-xs text-gray-500">
              Page {page} of{" "}
              {Math.max(
                1,
                data.totalPages ??
                  Math.ceil(
                    data.total / data.limit,
                  ),
              )}
            </p>

            <div className="flex gap-2">

              <button
                disabled={page <= 1}
                className={secondaryButton}
                onClick={() =>
                  setPage((value) => value - 1)
                }
              >
                <ArrowLeft size={15} />
                Previous
              </button>

              <button
                disabled={
                  page * data.limit >=
                  data.total
                }
                className={secondaryButton}
                onClick={() =>
                  setPage((value) => value + 1)
                }
              >
                Next
                <ArrowRight size={15} />
              </button>

            </div>
          </div>

        )}

      </section>
    </div>
  );
}
