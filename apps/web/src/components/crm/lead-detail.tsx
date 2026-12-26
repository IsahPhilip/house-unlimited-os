"use client";

import { useWorkspacePreferences } from "@/components/account/workspace-preferences";

import {
  useEffect,
  useState,
} from "react";

import type {
  FormEvent,
} from "react";

import Link from "next/link";

import {
  ArrowLeft,
  Pencil,
  UserRound,
  Phone,
  Mail,
} from "lucide-react";

import {
  crmRequest,
  STATUSES,
  ACTIVITY_TYPES,

  formatMoney,
  label,
} from "@/lib/crm";

import type {
  LeadRecord,
  ActivityRecord,
  Paginated,
  Assignee,
} from "@/lib/crm";

import LeadForm from "./lead-form";

import {
  Field,
  ErrorMessage,
  StatusBadge,
  inputClass,
  primaryButton,
  secondaryButton,
} from "./crm-ui";

type DetailData = {
  record: LeadRecord;
  activities: Paginated<ActivityRecord>;
  assignees: Assignee[];
};

type Result = {
  key: string;
  data?: DetailData;
  error?: string;
};

type Props = {
  initial: LeadRecord;
  staffId: string;
  permissions: string[];
};

export default function LeadDetail({
  initial,
  staffId,
  permissions,
}: Props) {
  const { format: { dateTime: formatDate } } = useWorkspacePreferences();
  const id = initial.lead.id;

  const canAssign = permissions.includes(
    "leads:assign",
  );

  const canUpdateAll = permissions.includes(
    "leads:update:all",
  );

  const [revision, setRevision] =
    useState(0);

  const [activityPage, setActivityPage] =
    useState(1);

  const [result, setResult] =
    useState<Result | null>(null);

  const [editing, setEditing] =
    useState(false);

  const [busy, setBusy] =
    useState(false);

  const [actionError, setActionError] =
    useState("");

  const key =
    `${revision}:${activityPage}`;

  useEffect(() => {
    const controller =
      new AbortController();

    async function load() {
      try {
        const [
          record,
          activities,
          assignees,
        ] = await Promise.all([
          crmRequest<LeadRecord>(
            `/leads/${id}`,
            {
              signal:
                controller.signal,
            },
          ),

          crmRequest<
            Paginated<ActivityRecord>
          >(
            `/leads/${id}/activities?page=${activityPage}&limit=20`,
            {
              signal:
                controller.signal,
            },
          ),

          canAssign
            ? crmRequest<Assignee[]>(
                "/leads/assignees",
                {
                  signal:
                    controller.signal,
                },
              )
            : Promise.resolve([]),
        ]);

        if (!controller.signal.aborted) {
          setResult({
            key,
            data: {
              record,
              activities,
              assignees,
            },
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
              : "Unable to load lead.",
        });
      }
    }

    void load();

    return () => controller.abort();
  }, [
    id,
    key,
    activityPage,
    canAssign,
  ]);

  const loading = result?.key !== key;

  const data = result?.data;

  const record =
    data?.record ?? initial;

  const {
    lead,
    contact,
    assigneeName,
  } = record;

  const canEdit =
    canUpdateAll ||
    (
      permissions.includes(
        "leads:update:assigned",
      ) &&
      lead.assignedTo === staffId
    );

  function refresh() {
    setActivityPage(1);

    setRevision(
      (value) => value + 1,
    );
  }

  async function mutate(
    path: string,
    method: "POST" | "PATCH",
    body: Record<string, unknown>,
  ) {
    if (busy || loading) {
      return false;
    }

    setBusy(true);
    setActionError("");

    try {
      await crmRequest(path, {
        method,
        body: JSON.stringify(body),
      });

      refresh();

      return true;
    } catch (error) {
      setActionError(
        error instanceof Error
          ? error.message
          : "Unable to complete action.",
      );

      return false;
    } finally {
      setBusy(false);
    }
  }

  async function saveStatus(
    event: FormEvent<HTMLFormElement>,
  ) {
    event.preventDefault();

    const form = new FormData(
      event.currentTarget,
    );

    await mutate(
      `/leads/${id}/status`,
      "PATCH",
      {
        status: form.get("status"),
      },
    );
  }

  async function saveAssignment(
    event: FormEvent<HTMLFormElement>,
  ) {
    event.preventDefault();

    const form = new FormData(
      event.currentTarget,
    );

    await mutate(
      `/leads/${id}/assign`,
      "PATCH",
      {
        assignedTo:
          form.get("assignedTo") || null,
      },
    );
  }

  async function saveActivity(
    event: FormEvent<HTMLFormElement>,
  ) {
    event.preventDefault();

    const element = event.currentTarget;

    const form = new FormData(element);

    const saved = await mutate(
      `/leads/${id}/activities`,
      "POST",
      {
        type: form.get("type"),
        description:
          form.get("description"),
      },
    );

    if (saved) {
      element.reset();
    }
  }

  if (
    result?.key === key &&
    result.error
  ) {
    return (
      <div className="space-y-5">
        <ErrorMessage
          message={result.error}
        />

        <Link
          href="/leads"
          className={secondaryButton}
        >
          Return to leads
        </Link>
      </div>
    );
  }

  const disabled =
    busy || loading || editing;

  return (
    <div className="space-y-6">

      <Link
        href="/leads"
        className="inline-flex items-center gap-2 text-sm font-medium text-[#005555]"
      >
        <ArrowLeft size={16} />
        Back to leads
      </Link>

      <header className="flex flex-wrap items-center justify-between gap-4">

        <div>

          <h1 className="text-2xl font-bold">
            {contact.fullName ||
              "Unnamed contact"}
          </h1>

          <div className="mt-3 flex items-center gap-3">

            <StatusBadge
              status={lead.status}
            />

            <span className="text-sm text-gray-500">
              {label(lead.priority)}
              {" "}priority
            </span>

          </div>
        </div>

        {canEdit && !editing && (
          <button
            disabled={loading || busy}
            onClick={() =>
              setEditing(true)
            }
            className={secondaryButton}
          >
            <Pencil size={16} />
            Edit lead
          </button>
        )}

      </header>

      <ErrorMessage
        message={actionError}
      />

      {loading && (
        <p className="text-xs text-gray-500">
          Refreshing lead information...
        </p>
      )}

      {editing && (
        <LeadForm
          initial={lead}
          onCancel={() =>
            setEditing(false)
          }
          onSaved={() => {
            setEditing(false);
            refresh();
          }}
        />
      )}

      <div className="grid items-start gap-6 xl:grid-cols-[1fr_1.15fr]">

        <div className="space-y-6">

          {/* Contact */}

          <section className="rounded-xl border border-gray-200 bg-white p-5">

            <h2 className="flex items-center gap-2 font-semibold">
              <UserRound
                size={20}
                className="text-[#005555]"
              />
              Contact information
            </h2>

            <div className="mt-5 space-y-3 text-sm">

              <p className="font-medium">
                {contact.fullName ||
                  "Unnamed contact"}
              </p>

              <p className="flex items-center gap-2 text-gray-600">
                <Phone size={16} />
                {contact.phoneE164 ||
                  "No phone number"}
              </p>

              <p className="flex items-center gap-2 break-all text-gray-600">
                <Mail size={16} />
                {contact.email ||
                  "No email address"}
              </p>

            </div>
          </section>

          {/* Property information */}

          <section className="rounded-xl border border-gray-200 bg-white p-5">

            <h2 className="font-semibold">
              Lead information
            </h2>

            <dl className="mt-5 grid gap-5 sm:grid-cols-2">

              {[
                [
                  "Property",
                  lead.propertyInterest,
                ],
                [
                  "Property type",
                  lead.propertyType
                    ? label(
                        lead.propertyType,
                      )
                    : null,
                ],
                [
                  "Location",
                  lead.preferredLocation,
                ],
                [
                  "Lead source",
                  label(lead.source),
                ],
                [
                  "Channel",
                  label(lead.channel),
                ],
                [
                  "Campaign",
                  lead.campaignName,
                ],
                [
                  "Minimum budget",
                  formatMoney(
                    lead.budgetMinNgn,
                  ),
                ],
                [
                  "Maximum budget",
                  formatMoney(
                    lead.budgetMaxNgn,
                  ),
                ],
                [
                  "Last contacted (WAT)",
                  formatDate(
                    lead.lastContactedAt,
                  ),
                ],
                [
                  "Next follow-up (WAT)",
                  formatDate(
                    lead.nextFollowUpAt,
                  ),
                ],
              ].map(([title, value]) => (
                <div key={title}>

                  <dt className="text-xs text-gray-500">
                    {title}
                  </dt>

                  <dd className="mt-1 break-words text-sm font-medium">
                    {value || "—"}
                  </dd>

                </div>
              ))}

            </dl>
          </section>

          {/* Status */}

          {canEdit && (

            <section className="rounded-xl border border-gray-200 bg-white p-5">

              <h2 className="font-semibold">
                Lead status
              </h2>

              <form
                key={lead.status}
                onSubmit={saveStatus}
                className="mt-4 space-y-3"
              >
                <select
                  name="status"
                  aria-label="Lead status"
                  defaultValue={lead.status}
                  disabled={disabled}
                  className={inputClass}
                >

                  {STATUSES
                    .filter(
                      (status) =>
                        status !==
                          "converted" ||
                        canUpdateAll ||
                        lead.status ===
                          "converted",
                    )
                    .map((status) => (
                      <option
                        key={status}
                        value={status}
                        disabled={
                          status ===
                            "converted" &&
                          !canUpdateAll
                        }
                      >
                        {label(status)}
                      </option>
                    ))}

                </select>

                <button
                  disabled={disabled}
                  className={primaryButton}
                >
                  Update status
                </button>

              </form>
            </section>

          )}

          {/* Assignment */}

          <section className="rounded-xl border border-gray-200 bg-white p-5">

            <h2 className="font-semibold">
              Assignment
            </h2>

            <p className="mt-3 text-sm text-gray-600">
              {assigneeName ||
                "Unassigned"}
            </p>

            {canAssign && data && (

              <form
                key={
                  lead.assignedTo ??
                  "unassigned"
                }
                onSubmit={saveAssignment}
                className="mt-4 space-y-3"
              >

                <select
                  name="assignedTo"
                  aria-label="Assigned staff"
                  defaultValue={
                    lead.assignedTo ?? ""
                  }
                  disabled={disabled}
                  className={inputClass}
                >

                  <option value="">
                    Unassigned
                  </option>

                  {lead.assignedTo &&
                    !data.assignees.some(
                      (item) =>
                        item.id ===
                        lead.assignedTo,
                    ) && (
                      <option
                        value={
                          lead.assignedTo
                        }
                        disabled
                      >
                        Current assignee
                        unavailable
                      </option>
                    )}

                  {data.assignees.map(
                    (item) => (
                      <option
                        key={item.id}
                        value={item.id}
                      >
                        {item.name}
                      </option>
                    ),
                  )}

                </select>

                <button
                  disabled={disabled}
                  className={primaryButton}
                >
                  Save assignment
                </button>

              </form>

            )}

          </section>

        </div>

        {/* Activity history */}

        <div className="space-y-6">

          {canEdit && (

            <section className="rounded-xl border border-gray-200 bg-white p-5">

              <h2 className="font-semibold">
                Record activity
              </h2>

              <form
                onSubmit={saveActivity}
                className="mt-4 space-y-4"
              >

                <Field title="Activity type">
                  <select
                    name="type"
                    defaultValue="note"
                    disabled={disabled}
                    className={inputClass}
                  >
                    {ACTIVITY_TYPES.map(
                      (item) => (
                        <option
                          key={item}
                          value={item}
                        >
                          {label(item)}
                        </option>
                      ),
                    )}
                  </select>
                </Field>

                <Field title="Notes">
                  <textarea
                    name="description"
                    rows={4}
                    required
                    maxLength={4000}
                    disabled={disabled}
                    placeholder="Record communication or the customer's response..."
                    className={inputClass}
                  />
                </Field>

                <button
                  disabled={disabled}
                  className={primaryButton}
                >
                  Save activity
                </button>

              </form>
            </section>

          )}

          <section className="rounded-xl border border-gray-200 bg-white p-5">

            <h2 className="font-semibold">
              Activity history
            </h2>

            <div className="mt-6 space-y-6">

              {loading ? (

                <p className="text-sm text-gray-500">
                  Loading activities...
                </p>

              ) : data?.activities.items.length ? (

                data.activities.items.map(
                  ({
                    activity,
                    performedByName,
                  }) => (
                    <article
                      key={activity.id}
                      className="relative border-l-2 border-[#005555]/20 pb-3 pl-5"
                    >

                      <div className="absolute -left-[6px] top-1 h-2.5 w-2.5 rounded-full bg-[#005555]" />

                      <h3 className="text-sm font-semibold">
                        {label(activity.type)}
                      </h3>

                      {activity.description && (
                        <p className="mt-2 whitespace-pre-wrap break-words text-sm text-gray-600">
                          {activity.description}
                        </p>
                      )}

                      {activity.type ===
                        "status_changed" && (
                          <p className="mt-2 text-xs text-[#005555]">
                            {label(
                              String(
                                activity.details.previousStatus ??
                                  "",
                              ),
                            )}
                            {" → "}
                            {label(
                              String(
                                activity.details.newStatus ??
                                  "",
                              ),
                            )}
                          </p>
                        )}

                      <p className="mt-3 text-xs text-gray-400">
                        {performedByName ||
                          "System"}
                        {" · "}
                        {formatDate(
                          activity.createdAt,
                        )}
                      </p>

                    </article>
                  ),
                )

              ) : (

                <p className="text-sm text-gray-500">
                  No activities recorded.
                </p>

              )}

            </div>

            {data && !loading && (
              <div className="mt-5 flex justify-between gap-3">

                <button
                  disabled={
                    activityPage === 1 ||
                    busy
                  }
                  className={secondaryButton}
                  onClick={() =>
                    setActivityPage(
                      (value) => value - 1,
                    )
                  }
                >
                  Previous
                </button>

                <button
                  disabled={
                    activityPage *
                      data.activities.limit >=
                      data.activities.total ||
                    busy
                  }
                  className={secondaryButton}
                  onClick={() =>
                    setActivityPage(
                      (value) => value + 1,
                    )
                  }
                >
                  Older activities
                </button>

              </div>
            )}

          </section>

        </div>

      </div>
    </div>
  );
}