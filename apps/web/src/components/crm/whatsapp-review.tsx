"use client";

import { useWorkspacePreferences } from "@/components/account/workspace-preferences";

import { useEffect, useState } from "react";
import type { FormEvent } from "react";

import { crmRequest } from "@/lib/crm";
import type { LeadRecord, Paginated } from "@/lib/crm";
import {
  ErrorMessage,
  inputClass,
  primaryButton,
  secondaryButton,
} from "./crm-ui";

type ReviewMessage = {
  id: string;
  senderId: string;
  senderName: string | null;
  senderPhone: string | null;
  messageType: string;
  textContent: string | null;
  reviewReason: string | null;
  providerTimestamp: string;
  canRetry: boolean;
};

type Decision =
  { action: "retry" | "dismiss" } | { action: "link"; leadId: string };

const reasons: Record<string, string> = {
  ambiguous_active_lead: "No single active lead matched",
  previous_lead_requires_review: "The sender has a previous lead",
  processing_failed: "Automatic processing failed",
  unsupported_or_empty_message: "Unsupported or empty message",
  unverified_phone_number: "The sender’s number could not be verified",
};

function LeadPicker({
  message,
  disabled,
  onSelect,
}: {
  message: ReviewMessage;
  disabled: boolean;
  onSelect: (leadId: string) => void;
}) {
  const { format: { dateTime: formatDate } } = useWorkspacePreferences();
  const [query, setQuery] = useState(message.senderPhone ?? "");
  const [matches, setMatches] = useState<LeadRecord[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  async function search(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setLoading(true);
    setMatches(null);
    setError("");
    try {
      const params = new URLSearchParams({ q: query.trim(), limit: "10" });
      const result = await crmRequest<Paginated<LeadRecord>>(
        `/leads?${params}`,
      );
      setMatches(
        message.senderPhone
          ? result.items.filter(
              ({ contact }) => contact.phoneE164 === message.senderPhone,
            )
          : result.items,
      );
    } catch (error) {
      setError(error instanceof Error ? error.message : "Lead search failed.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="space-y-3 border-t border-slate-200 pt-4">
      {!message.senderPhone && (
        <p className="text-sm text-slate-600">
          Verify the sender’s identity before linking this message.
        </p>
      )}
      <form onSubmit={search} className="flex flex-wrap items-end gap-2">
        <label className="grow text-sm font-medium">
          Search leads
          <input
            className={inputClass}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        </label>
        <button
          className={secondaryButton}
          disabled={disabled || loading || !query.trim()}
        >
          {loading ? "Searching…" : "Search"}
        </button>
      </form>
      {error && <ErrorMessage message={error} />}
      {matches?.length === 0 && (
        <p className="text-sm text-slate-600">No matching leads.</p>
      )}
      {matches && matches.length > 0 && (
        <ul className="divide-y divide-slate-200">
          {matches.map(({ lead, contact }) => (
            <li
              key={lead.id}
              className="flex flex-wrap items-center justify-between gap-3 py-2"
            >
              <span className="text-sm">
                {contact.fullName || contact.phoneE164 || "Contact"} ·{" "}
                {lead.propertyInterest || "General enquiry"} ·{" "}
                {formatDate(lead.createdAt)}
              </span>
              <button
                type="button"
                className={secondaryButton}
                disabled={disabled}
                onClick={() => onSelect(lead.id)}
              >
                Link to this lead
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export default function WhatsAppReview() {
  const { format: { dateTime: formatDate } } = useWorkspacePreferences();
  const [page, setPage] = useState(1);
  const [revision, setRevision] = useState(0);
  const [data, setData] = useState<Paginated<ReviewMessage> | null>(null);
  const [loadError, setLoadError] = useState("");
  const [actionError, setActionError] = useState("");
  const [selected, setSelected] = useState<string>();
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState("");
  const limit = 20;

  function changePage(nextPage: number) {
    setData(null);
    setSelected(undefined);
    setLoadError("");
    setActionError("");
    setPage(nextPage);
  }

  useEffect(() => {
    const controller = new AbortController();
    crmRequest<Paginated<ReviewMessage>>(
      `/whatsapp-review?page=${page}&limit=${limit}`,
      {
        signal: controller.signal,
      },
    )
      .then((result) => {
        if (controller.signal.aborted) return;
        if (page > 1 && result.items.length === 0) {
          setPage(Math.max(1, Math.ceil(result.total / limit)));
        } else {
          setData(result);
        }
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) {
          setLoadError(
            error instanceof Error
              ? error.message
              : "The review queue could not be loaded.",
          );
        }
      });
    return () => controller.abort();
  }, [page, revision]);

  async function review(id: string, decision: Decision) {
    if (
      decision.action === "dismiss" &&
      !window.confirm("Dismiss this message from the review queue?")
    )
      return;
    setSaving(true);
    setActionError("");
    setNotice("");
    try {
      await crmRequest<void>(`/whatsapp-review/${id}`, {
        method: "POST",
        body: JSON.stringify(decision),
      });
      setNotice(
        {
          retry: "Message queued for retry.",
          link: "Message linked to the lead.",
          dismiss: "Message dismissed.",
        }[decision.action],
      );
      setSelected(undefined);
      setData(null);
      setRevision((value) => value + 1);
    } catch (error) {
      setActionError(
        error instanceof Error
          ? error.message
          : "The message could not be updated.",
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="space-y-4" aria-label="Messages awaiting review">
      {notice && (
        <p role="status" className="text-sm text-teal-800">
          {notice}
        </p>
      )}
      {actionError && <ErrorMessage message={actionError} />}
      {loadError && <ErrorMessage message={loadError} />}
      {(loadError || actionError) && (
        <button
          className={secondaryButton}
          type="button"
          onClick={() => {
            changePage(page);
            setRevision((value) => value + 1);
          }}
        >
          Refresh queue
        </button>
      )}
      {!data && !loadError && <p role="status">Loading messages…</p>}
      {data?.items.length === 0 && (
        <p>No WhatsApp messages are awaiting review.</p>
      )}
      {data?.items.map((message) => (
        <article
          key={message.id}
          className="space-y-4 rounded-xl border border-slate-200 bg-white p-5"
        >
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="font-semibold text-slate-900">
              {message.senderName || message.senderPhone || message.senderId}
            </h2>
            <p className="text-sm text-slate-600">
              {formatDate(message.providerTimestamp)}
            </p>
          </div>
          <p className="text-sm text-slate-600">
            {reasons[message.reviewReason ?? ""] ?? "Manual review required"}
          </p>
          <p className="whitespace-pre-wrap break-words text-sm">
            {message.textContent?.trim() || `[${message.messageType} message]`}
          </p>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className={primaryButton}
              disabled={saving}
              aria-expanded={selected === message.id}
              onClick={() =>
                setSelected(selected === message.id ? undefined : message.id)
              }
            >
              {selected === message.id ? "Close lead search" : "Link to a lead"}
            </button>
            {message.canRetry && (
              <button
                type="button"
                className={secondaryButton}
                disabled={saving}
                onClick={() => void review(message.id, { action: "retry" })}
              >
                Retry
              </button>
            )}
            <button
              type="button"
              className={secondaryButton}
              disabled={saving}
              onClick={() => void review(message.id, { action: "dismiss" })}
            >
              Dismiss
            </button>
          </div>
          {selected === message.id && (
            <LeadPicker
              message={message}
              disabled={saving}
              onSelect={(leadId) =>
                void review(message.id, { action: "link", leadId })
              }
            />
          )}
        </article>
      ))}
      {data && data.total > limit && (
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            className={secondaryButton}
            disabled={page === 1 || saving}
            onClick={() => changePage(page - 1)}
          >
            Previous
          </button>
          <span className="text-sm">
            Page {page} of {Math.ceil(data.total / limit)}
          </span>
          <button
            type="button"
            className={secondaryButton}
            disabled={page * limit >= data.total || saving}
            onClick={() => changePage(page + 1)}
          >
            Next
          </button>
        </div>
      )}
    </section>
  );
}
