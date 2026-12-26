"use client";

import { useWorkspacePreferences } from "@/components/account/workspace-preferences";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { ArrowLeft, ArrowUpRight, RefreshCw, ShieldCheck } from "lucide-react";

import {
  ErrorMessage,
  inputClass,
  primaryButton,
  secondaryButton,
  StatusBadge,
} from "@/components/crm/crm-ui";
import { CrmRequestError, crmRequest,  label } from "@/lib/crm";
import type { Paginated } from "@/lib/crm";
import { reviewReasons } from "@/lib/whatsapp-inbox";
import type {
  ReviewItem,
  ReviewResolution,
  ReviewResult,
} from "@/lib/whatsapp-inbox";
import { inboxIntervals } from "@/lib/inbox-polling";
import {
  inboxError,
  isAccessError,
  SyncStatus,
  useCrmQuery,
  useWhatsAppUnread,
} from "./inbox-data";
import {
  Avatar,
  EmptyState,
  iconButton,
  InboxPager,
  LoadError,
  LoadingRows,
  MessageContent,
  useInboxAction,
} from "./inbox-ui";

const reviewPath = "/whatsapp/review";

export default function InboxReview({ canCreate }: { canCreate: boolean }) {
  const { format: { dateTime: formatDate } } = useWorkspacePreferences();
  const [page, setPage] = useState(1);
  const [reason, setReason] = useState("");
  const [selected, setSelected] = useState<string>();
  const [revision, setRevision] = useState(0);
  const [notice, setNotice] = useState<{
    message: string;
    conversationId?: string;
    leadId?: string;
  }>();
  const { refresh: refreshUnread } = useWhatsAppUnread();
  const query = new URLSearchParams({ page: String(page) });
  if (reason) query.set("reason", reason);
  const queue = useCrmQuery<Paginated<ReviewItem>>(
    `${reviewPath}?${query}`,
    revision,
    { interval: inboxIntervals.review },
  );

  function refresh() {
    setRevision((value) => value + 1);
    refreshUnread();
  }

  function resolved(result: ReviewResult) {
    setSelected(undefined);
    setNotice({
      message: "Review resolved.",
      conversationId: result.message.conversationId,
      leadId: result.lead.id,
    });
    refresh();
  }

  if (isAccessError(queue?.error))
    return (
      <div className="space-y-4">
        <Link href="/whatsapp" className={secondaryButton}>
          <ArrowLeft size={16} aria-hidden="true" /> Back to inbox
        </Link>
        <LoadError error={queue?.error} />
      </div>
    );

  return (
    <div className="space-y-4">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <Link href="/whatsapp" className={secondaryButton}>
          <ArrowLeft size={16} aria-hidden="true" /> Back to inbox
        </Link>
      </header>
      {notice && (
        <div
          role="status"
          className="flex flex-wrap items-center gap-3 rounded-lg border border-teal-100 bg-teal-50 px-4 py-3 text-sm text-[#005555]"
        >
          <p className="font-semibold">{notice.message}</p>
          {notice.conversationId && (
            <Link
              href={`/whatsapp/${notice.conversationId}`}
              prefetch={false}
              className="inline-flex items-center gap-1 font-medium underline"
            >
              View conversation <ArrowUpRight size={14} aria-hidden="true" />
            </Link>
          )}
          {notice.leadId && (
            <Link
              href={`/leads/${notice.leadId}`}
              className="font-medium underline"
            >
              View CRM lead
            </Link>
          )}
        </div>
      )}
      <div className="grid min-w-0 overflow-hidden rounded-xl border border-gray-200 bg-white shadow-sm md:grid-cols-[minmax(17rem,22rem)_minmax(0,1fr)]">
        <section
          aria-label="WhatsApp review queue"
          className={`min-w-0 border-gray-200 md:block md:border-r ${selected ? "hidden" : ""}`}
        >
          <div className="space-y-3 border-b border-gray-200 p-4">
            <div className="flex items-center justify-between gap-2">
              <h1 className="flex items-center gap-2 font-semibold">
                <ShieldCheck
                  size={19}
                  className="text-[#005555]"
                  aria-hidden="true"
                />{" "}
                Needs review
              </h1>
              <button
                type="button"
                className={iconButton}
                aria-label="Refresh review queue"
                onClick={refresh}
              >
                <RefreshCw size={16} aria-hidden="true" />
              </button>
            </div>
            <label className="block text-xs font-medium">
              Review reason
              <select
                value={reason}
                onChange={(event) => {
                  setReason(event.target.value);
                  setPage(1);
                  setSelected(undefined);
                }}
                className={`${inputClass} mt-1 py-2`}
              >
                <option value="">All reasons</option>
                {Object.entries(reviewReasons).map(([key, value]) => (
                  <option key={key} value={key}>
                    {value}
                  </option>
                ))}
              </select>
            </label>
          </div>
          {!queue && <LoadingRows label="Loading review queue" />}
          <SyncStatus
            status={queue?.status}
            stale={!!queue?.data && !!queue?.error}
          />
          {!!queue?.error && !queue?.data && (
            <LoadError error={queue.error} retry={refresh} />
          )}
          {queue?.data?.items.length === 0 && (
            <EmptyState
              title={
                reason
                  ? "No messages match this review reason"
                  : "No messages need review"
              }
            />
          )}
          <ul className="divide-y divide-gray-100">
            {queue?.data?.items.map((item) => {
              const name =
                item.senderName || item.verifiedPhone || "Unknown sender";
              return (
                <li key={item.id}>
                  <button
                    type="button"
                    aria-pressed={item.id === selected}
                    onClick={() => {
                      setNotice(undefined);
                      setSelected(item.id);
                    }}
                    className={`flex w-full min-w-0 gap-3 border-l-2 p-3 text-left focus-visible:outline-2 focus-visible:outline-inset focus-visible:outline-[#005555] ${item.id === selected ? "border-[#005555] bg-[#eaf3f3]" : "border-transparent hover:bg-gray-50"}`}
                  >
                    <Avatar name={name} />
                    <span className="min-w-0 grow">
                      <span className="block truncate text-sm font-semibold">
                        {name}
                      </span>
                      <span className="block truncate text-xs text-gray-600">
                        {reviewReasons[item.reviewReason ?? ""] ??
                          label(item.reviewReason ?? "manual_review")}
                      </span>
                      <time
                        dateTime={item.receivedAt}
                        className="mt-1 block text-xs text-gray-500"
                      >
                        {formatDate(item.receivedAt)}
                      </time>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
          {queue?.data && (
            <InboxPager
              {...queue.data}
              onPage={(value) => {
                setPage(value);
                setSelected(undefined);
              }}
            />
          )}
        </section>
        {!selected ? (
          <div className="hidden min-h-72 place-items-center bg-[#f6f8f8] md:grid">
            <EmptyState title="Select a message to review" />
          </div>
        ) : (
          <ReviewDetail
            key={selected}
            id={selected}
            revision={revision}
            canCreate={canCreate}
            onClose={() => setSelected(undefined)}
            onResolved={resolved}
            onConflict={(error) => {
              setNotice({
                message: error
                  ? `${inboxError(error)} The queue has been refreshed.`
                  : "Review queue refreshed.",
              });
              refresh();
            }}
          />
        )}
      </div>
    </div>
  );
}

function ReviewDetail({
  id,
  revision,
  canCreate,
  onResolved,
  onClose,
  onConflict,
}: {
  id: string;
  revision: number;
  canCreate: boolean;
  onResolved: (result: ReviewResult) => void;
  onClose: () => void;
  onConflict: (error?: unknown) => void;
}) {
  const { format: { dateTime: formatDate } } = useWorkspacePreferences();
  const result = useCrmQuery<ReviewItem>(`${reviewPath}/${id}`, revision, {
    interval: inboxIntervals.review,
  });
  const heading = useRef<HTMLHeadingElement>(null);
  const loaded = Boolean(result?.data);
  useEffect(() => {
    if (loaded) heading.current?.focus({ preventScroll: true });
  }, [loaded]);

  return (
    <section
      aria-label="Selected review message"
      className="min-w-0 space-y-4 p-4"
    >
      <button
        className={`${secondaryButton} md:hidden`}
        type="button"
        onClick={onClose}
      >
        <ArrowLeft size={15} aria-hidden="true" /> Back to review queue
      </button>
      {!result && <LoadingRows label="Loading review message" />}
      <SyncStatus
        status={result?.status}
        stale={!!result?.data && !!result?.error}
      />
      {!!result?.error && !result?.data && (
        <>
          <LoadError
            error={result.error}
            retry={isAccessError(result.error) ? undefined : () => onConflict()}
          />
          {isAccessError(result.error) && (
            <button type="button" className={secondaryButton} onClick={onClose}>
              Close message
            </button>
          )}
        </>
      )}
      {result?.data && (
        <>
          <div className="space-y-1">
            <h2
              ref={heading}
              tabIndex={-1}
              className="text-lg font-semibold [overflow-wrap:anywhere]"
            >
              {result.data.senderName ||
                result.data.verifiedPhone ||
                "Unknown sender"}
            </h2>
            <p className="text-sm text-gray-600">
              {result.data.senderIdentityType === "bsuid"
                ? "Business-scoped WhatsApp ID"
                : label(result.data.senderIdentityType)}{" "}
              · {formatDate(result.data.receivedAt)}
            </p>
            {result.data.verifiedPhone && (
              <p className="text-sm text-gray-600">
                {result.data.verifiedPhone}
              </p>
            )}
            <p className="text-sm font-medium text-amber-800">
              {reviewReasons[result.data.reviewReason ?? ""] ??
                label(result.data.reviewReason ?? "manual_review")}
            </p>
          </div>
          <div className="rounded-lg border border-gray-200 bg-[#f6f8f8] p-3">
            <MessageContent message={result.data} />
          </div>
          <ReviewDecision
            item={result.data}
            canCreate={canCreate}
            onResolved={onResolved}
            onConflict={onConflict}
          />
        </>
      )}
    </section>
  );
}

function ReviewDecision({
  item,
  canCreate,
  onResolved,
  onConflict,
}: {
  item: ReviewItem;
  canCreate: boolean;
  onResolved: (result: ReviewResult) => void;
  onConflict: (error?: unknown) => void;
}) {
  const [mode, setMode] = useState<"link" | "create_lead">(
    item.potentialLeads.length ? "link" : "create_lead",
  );
  const [leadId, setLeadId] = useState("");
  const [note, setNote] = useState("");
  const action = useInboxAction((error) => {
    if (
      isAccessError(error) ||
      (error instanceof CrmRequestError && error.status === 409)
    )
      onConflict(error);
  });

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (
      !item.verifiedPhone ||
      !note.trim() ||
      (mode === "link" ? !leadId : !canCreate)
    )
      return;
    const property = String(
      new FormData(event.currentTarget).get("propertyInterest") ?? "",
    ).trim();
    const body: ReviewResolution =
      mode === "link"
        ? { action: "link", leadId, note: note.trim() }
        : {
            action: "create_lead",
            lead: property ? { propertyInterest: property } : {},
            note: note.trim(),
          };
    void action.run(
      (signal) =>
        crmRequest<ReviewResult>(`${reviewPath}/${item.id}/resolve`, {
          method: "POST",
          body: JSON.stringify(body),
          signal,
        }),
      (result) => {
        onResolved(result);
      },
    );
  }

  return (
    <div className="space-y-4 border-t border-gray-200 pt-4">
      <section aria-label="Eligible CRM leads" className="space-y-2">
        <h3 className="text-sm font-semibold">Eligible CRM leads</h3>
        {item.potentialLeads.length ? (
          <ul className="space-y-2">
            {item.potentialLeads.map((lead) => (
              <li
                key={lead.id}
                className="flex flex-wrap items-center gap-2 rounded-md border border-gray-200 p-2 text-sm"
              >
                <Link
                  href={`/leads/${lead.id}`}
                  className="min-w-0 grow font-medium text-[#005555] [overflow-wrap:anywhere] hover:underline"
                >
                  {lead.propertyInterest ?? "General enquiry"} ·{" "}
                  {lead.id.slice(0, 8)}
                </Link>
                <StatusBadge status={lead.status} />
                <span className="text-xs text-gray-600 [overflow-wrap:anywhere]">
                  {lead.assignedTo?.name ?? "Unassigned"}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-gray-600">No eligible lead matches.</p>
        )}
      </section>
      {!item.verifiedPhone ? (
        <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
          A verified phone number is required to resolve this sender in the CRM.
        </p>
      ) : (
        (canCreate || item.potentialLeads.length > 0) && (
          <form onSubmit={submit} className="space-y-3">
            <label className="block text-sm font-medium">
              Resolution action
              <select
                className={`${inputClass} mt-1`}
                value={mode}
                disabled={action.busy}
                onChange={(event) => setMode(event.target.value as typeof mode)}
              >
                {item.potentialLeads.length > 0 && (
                  <option value="link">Link an existing lead</option>
                )}
                {canCreate && (
                  <option value="create_lead">Create a CRM lead</option>
                )}
              </select>
            </label>
            {mode === "link" ? (
              <label className="block text-sm font-medium">
                CRM lead
                <select
                  required
                  value={leadId}
                  disabled={action.busy}
                  className={`${inputClass} mt-1`}
                  onChange={(event) => setLeadId(event.target.value)}
                >
                  <option value="">Select a lead</option>
                  {item.potentialLeads.map((lead) => (
                    <option key={lead.id} value={lead.id}>
                      {lead.propertyInterest ?? "General enquiry"} ·{" "}
                      {lead.id.slice(0, 8)}
                    </option>
                  ))}
                </select>
              </label>
            ) : (
              <label className="block text-sm font-medium">
                Property interest{" "}
                <span className="font-normal text-gray-500">(optional)</span>
                <input
                  name="propertyInterest"
                  maxLength={255}
                  disabled={action.busy}
                  className={`${inputClass} mt-1`}
                />
              </label>
            )}
            <label className="block text-sm font-medium">
              Resolution note
              <textarea
                required
                rows={4}
                maxLength={4000}
                value={note}
                disabled={action.busy}
                className={`${inputClass} mt-1`}
                onChange={(event) => setNote(event.target.value)}
              />
            </label>
            {!!action.error && (
              <ErrorMessage message={inboxError(action.error)} />
            )}
            <button
              className={primaryButton}
              disabled={
                action.busy || !note.trim() || (mode === "link" && !leadId)
              }
            >
              {action.busy ? "Resolving…" : "Resolve message"}
            </button>
          </form>
        )
      )}
    </div>
  );
}
