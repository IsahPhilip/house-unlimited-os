"use client";

import { useWorkspacePreferences } from "@/components/account/workspace-preferences";

import { useRef, useState } from "react";
import type { FormEvent } from "react";
import { Send } from "lucide-react";

import {
  ErrorMessage,
  inputClass,
  primaryButton,
} from "@/components/crm/crm-ui";
import { crmRequest } from "@/lib/crm";
import { inboxIntervals } from "@/lib/inbox-polling";
import { conversationsPath, deliveryLabels } from "@/lib/whatsapp-inbox";
import type {
  LeadSummary,
  QueuedReply,
  ReplyEligibility,
} from "@/lib/whatsapp-inbox";
import { inboxError, isAccessError, useCrmQuery } from "./inbox-data";
import { useInboxAction } from "./inbox-ui";

const reasons: Record<string, string> = {
  outbound_disabled: "WhatsApp replies are disabled.",
  sending_scope_changed:
    "This conversation does not use the configured sending number.",
  unverified_recipient:
    "A verified WhatsApp phone matching this CRM contact is required.",
  test_recipient_not_allowed:
    "This recipient is not approved for the Meta test number.",
  customer_opted_out: "The customer opted out of WhatsApp messages.",
  preference_review:
    "Review the customer’s communication preference before replying.",
  lead_ineligible: "This lead is ineligible for WhatsApp replies.",
  service_window_closed: "The 24-hour customer service window is closed.",
};

export default function ReplyComposer({
  conversationId,
  lead,
  active,
  revision,
  onQueued,
  onScopeChange,
}: {
  conversationId: string;
  lead: LeadSummary;
  active: boolean;
  revision: number;
  onQueued: () => void;
  onScopeChange: () => void;
}) {
  const { format: { dateTime: formatDate } } = useWorkspacePreferences();
  const [refresh, setRefresh] = useState(0);
  const [draft, setDraft] = useState("");
  const request = useRef<{ text: string; key: string } | null>(null);
  const base = `${conversationsPath}/${conversationId}`;
  const result = useCrmQuery<ReplyEligibility>(
    `${base}/messaging-eligibility?${new URLSearchParams({ leadId: lead.id })}`,
    revision + refresh,
    { interval: inboxIntervals.details, enabled: active },
  );
  const action = useInboxAction((error) => {
    setRefresh((value) => value + 1);
    if (isAccessError(error)) onScopeChange();
  });
  const eligibility = result?.data;
  const canSend =
    eligibility?.eligible &&
    !result?.error &&
    result?.status !== "offline" &&
    result?.status !== "reconnecting";

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const text = draft.trim();
    if (
      !canSend ||
      action.busy ||
      !text ||
      !eligibility.windowExpiresAt ||
      Date.parse(eligibility.windowExpiresAt) <= Date.now()
    )
      return;
    if (request.current?.text !== text)
      request.current = { text, key: crypto.randomUUID() };
    const idempotencyKey = request.current.key;
    void action.run(
      (signal) =>
        crmRequest<QueuedReply>(`${base}/messages`, {
          method: "POST",
          body: JSON.stringify({ leadId: lead.id, text, idempotencyKey }),
          signal,
        }),
      (reply) => {
        setDraft("");
        request.current = null;
        onQueued();
        return reply.status === "queued"
          ? "Reply queued."
          : `Reply status: ${deliveryLabels[reply.status]}.`;
      },
    );
  }

  return (
    <form
      onSubmit={submit}
      aria-label="WhatsApp reply"
      className="space-y-2 border-t border-gray-200 bg-white px-4 py-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <label htmlFor="wa-reply" className="font-semibold">
          WhatsApp reply · {lead.propertyInterest || "General enquiry"}
        </label>
        {eligibility && (eligibility.eligible || draft) && (
          <span className="font-medium text-amber-800">
            {eligibility.mode === "mock"
              ? "Simulation"
              : "Meta development test"}
          </span>
        )}
      </div>
      <p className="text-xs text-gray-600" id="wa-reply-eligibility">
        {result?.status === "offline"
          ? "Offline · Reply unavailable"
          : result?.error
            ? inboxError(result.error)
            : eligibility?.eligible && eligibility.windowExpiresAt
              ? `Service window closes ${formatDate(eligibility.windowExpiresAt)}`
              : eligibility
                ? (reasons[eligibility.reason ?? ""] ??
                  "A WhatsApp reply is unavailable.")
                : "Checking reply eligibility…"}
      </p>
      {(eligibility?.eligible || draft) && (
        <div className="flex flex-wrap items-end gap-2">
          <textarea
            id="wa-reply"
            rows={2}
            maxLength={4096}
            value={draft}
            disabled={action.busy}
            aria-describedby="wa-reply-eligibility"
            className={`${inputClass} min-w-[12rem] flex-1 resize-y text-sm`}
            onChange={(event) => setDraft(event.target.value)}
          />
          <button
            type="submit"
            disabled={!canSend || !draft.trim() || action.busy}
            className={primaryButton}
          >
            <Send size={14} aria-hidden="true" />{" "}
            {action.busy ? "Queuing…" : "Queue reply"}
          </button>
        </div>
      )}
      {!!action.error && <ErrorMessage message={inboxError(action.error)} />}
      {action.notice && (
        <p role="status" className="text-xs font-medium text-[#005555]">
          {action.notice}
        </p>
      )}
    </form>
  );
}
