"use client";

import { useWorkspacePreferences } from "@/components/account/workspace-preferences";

import Link from "next/link";
import { useEffect, useRef } from "react";
import type { FormEvent } from "react";
import { ArrowUpRight, StickyNote } from "lucide-react";

import {
  ErrorMessage,
  inputClass,
  primaryButton,
  secondaryButton,
  StatusBadge,
} from "@/components/crm/crm-ui";
import { crmRequest,  formatMoney, label } from "@/lib/crm";
import type { Lead, LeadRecord } from "@/lib/crm";
import { inboxIntervals } from "@/lib/inbox-polling";
import type { ConversationDetails, LeadSummary } from "@/lib/whatsapp-inbox";
import {
  inboxError,
  isAccessError,
  SyncStatus,
  useCrmQuery,
} from "./inbox-data";
import { Avatar, LoadingRows, useInboxAction } from "./inbox-ui";
import { useInboxWorkspace } from "./inbox-workspace";

function Detail({
  name,
  value,
}: {
  name: string;
  value: string | null | undefined;
}) {
  if (!value) return null;
  return (
    <div>
      <dt className="text-xs text-gray-600">{name}</dt>
      <dd className="mt-0.5 text-sm font-medium [overflow-wrap:anywhere]">
        {value}
      </dd>
    </div>
  );
}

function budget(lead: Lead | undefined) {
  if (!lead) return null;
  const { budgetMinNgn: min, budgetMaxNgn: max } = lead;
  if (min && max) return `${formatMoney(min)} – ${formatMoney(max)}`;
  if (min) return `From ${formatMoney(min)}`;
  return max ? `Up to ${formatMoney(max)}` : null;
}

export default function CustomerDetails({
  conversation,
  lead,
  active,
  revision,
  onAssigned,
  onAddNote,
  onAccessError,
}: {
  conversation: ConversationDetails;
  lead?: LeadSummary;
  active: boolean;
  revision: number;
  onAssigned: () => void;
  onAddNote: () => void;
  onAccessError: (error: unknown) => void;
}) {
  const { format: { dateTime: formatDate } } = useWorkspacePreferences();
  const { staffId, permissions, assignees } = useInboxWorkspace();
  const record = useCrmQuery<LeadRecord>(
    lead ? `/leads/${lead.id}` : null,
    revision,
    { interval: inboxIntervals.details, enabled: active },
  );
  const action = useInboxAction(onAccessError);
  const deniedLead = useRef<string | undefined>(undefined);
  const current = record?.data?.lead;
  const phone =
    conversation.contact?.verifiedPhone ?? conversation.verifiedPhone;
  const name =
    conversation.contact?.name ||
    conversation.customerDisplayName ||
    phone ||
    "Unknown sender";
  const canUpdate =
    !!lead &&
    (permissions.includes("leads:update:all") ||
      (permissions.includes("leads:update:assigned") &&
        lead.assignedTo?.id === staffId));
  const canAssign = canUpdate && permissions.includes("leads:assign");

  useEffect(() => {
    if (record?.data) deniedLead.current = undefined;
    if (
      lead &&
      isAccessError(record?.error) &&
      deniedLead.current !== lead.id
    ) {
      deniedLead.current = lead.id;
      onAccessError(record?.error);
    }
  }, [lead, record?.data, record?.error, onAccessError]);

  function assign(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!lead) return;
    const assignedTo =
      String(new FormData(event.currentTarget).get("assignedTo") ?? "") || null;
    void action.run(
      (signal) =>
        crmRequest<Lead>(`/leads/${lead.id}/assign`, {
          method: "PATCH",
          body: JSON.stringify({ assignedTo }),
          signal,
        }),
      () => {
        onAssigned();
      },
    );
  }

  return (
    <div className="space-y-5 p-4">
      <div className="flex items-center gap-3">
        <Avatar name={name} />
        <div className="min-w-0">
          <p className="text-sm font-semibold [overflow-wrap:anywhere]">
            {name}
          </p>
          <p className="mt-0.5 text-xs text-gray-600 [overflow-wrap:anywhere]">
            {phone ?? "Verified phone unavailable"}
          </p>
        </div>
      </div>
      <dl className="space-y-3">
        <Detail
          name="Sender identity"
          value={
            phone
              ? "Verified phone"
              : conversation.senderIdentityType === "bsuid"
                ? "Business-scoped WhatsApp ID"
                : "Unresolved identity"
          }
        />
        <Detail name="WhatsApp username" value={conversation.senderUsername} />
      </dl>
      <section
        aria-label="Selected lead"
        className="space-y-3 border-t border-gray-200 pt-4"
      >
        <h3 className="text-sm font-semibold">Selected CRM lead</h3>
        {isAccessError(record?.error) ? (
          <p className="text-sm text-gray-600">
            This lead is no longer available to you.
          </p>
        ) : !lead ? (
          <p className="text-sm text-gray-600">
            No CRM lead is linked to this conversation.
          </p>
        ) : (
          <>
            <div className="flex min-w-0 flex-wrap items-center gap-2">
              <p className="min-w-0 text-sm font-medium [overflow-wrap:anywhere]">
                {lead.propertyInterest ?? "General enquiry"}
              </p>
              <StatusBadge status={lead.status} />
            </div>
            <dl className="space-y-3">
              <Detail name="Lead source" value={label(lead.source)} />
              <Detail
                name="Assigned representative"
                value={
                  lead.assignedTo?.name ??
                  (lead.assignedTo ? "Staff member" : "Unassigned")
                }
              />
              <Detail
                name="Preferred location"
                value={current?.preferredLocation}
              />
              <Detail name="Budget" value={budget(current)} />
              <Detail
                name="Next follow-up"
                value={
                  current?.nextFollowUpAt
                    ? formatDate(current.nextFollowUpAt)
                    : null
                }
              />
            </dl>
            {!record && <LoadingRows label="Loading lead details" count={1} />}
            <SyncStatus
              status={record?.status}
              stale={!!record?.data && !!record?.error}
            />
            {!!record?.error && !record?.data && (
              <ErrorMessage message={inboxError(record.error)} />
            )}
            <div className="flex flex-wrap gap-2 pt-1">
              <Link href={`/leads/${lead.id}`} className={secondaryButton}>
                View CRM lead <ArrowUpRight size={14} aria-hidden="true" />
              </Link>
              {canUpdate && (
                <button
                  type="button"
                  className={secondaryButton}
                  onClick={onAddNote}
                >
                  <StickyNote size={14} aria-hidden="true" /> Add note
                </button>
              )}
            </div>
            {canAssign && (
              <form
                key={`${lead.id}:${lead.assignedTo?.id}`}
                onSubmit={assign}
                className="space-y-2 border-t border-gray-100 pt-4"
              >
                <label className="block space-y-1 text-xs font-semibold">
                  Assign representative
                  <select
                    name="assignedTo"
                    defaultValue={lead.assignedTo?.id ?? ""}
                    disabled={!assignees?.data || action.busy}
                    className={`${inputClass} mt-1 py-2`}
                  >
                    <option value="">Unassigned</option>
                    {lead.assignedTo &&
                      !assignees?.data?.some(
                        ({ id }) => id === lead.assignedTo?.id,
                      ) && (
                        <option value={lead.assignedTo.id}>
                          {lead.assignedTo.name ?? "Current representative"}
                        </option>
                      )}
                    {assignees?.data?.map((employee) => (
                      <option key={employee.id} value={employee.id}>
                        {employee.name}
                      </option>
                    ))}
                  </select>
                </label>
                {!!assignees?.error && (
                  <p role="alert" className="text-xs text-[#D80000]">
                    The employee list could not be loaded.
                  </p>
                )}
                {!!action.error && (
                  <ErrorMessage message={inboxError(action.error)} />
                )}
                <button
                  className={primaryButton}
                  disabled={!assignees?.data || action.busy}
                >
                  {action.busy ? "Saving…" : "Save assignment"}
                </button>
              </form>
            )}
          </>
        )}
      </section>
    </div>
  );
}
