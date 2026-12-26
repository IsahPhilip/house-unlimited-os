"use client";

import { useState } from "react";
import type { FormEvent } from "react";
import { Bot } from "lucide-react";
import {
  Field,
  inputClass,
  primaryButton,
  secondaryButton,
} from "@/components/crm/crm-ui";
import { useInboxAction } from "@/components/whatsapp/inbox-ui";
import { crmRequest, label } from "@/lib/crm";
import { conversationsPath } from "@/lib/whatsapp-inbox";
import type { ConversationPage } from "@/lib/whatsapp-inbox";
import {
  AccountCard,
  AccountFeedback,
  AccountLoadError,
  AccountLoading,
  useAccountResource,
} from "./account-ui";
import { useWorkspacePreferences } from "./workspace-preferences";

type AutomationState = {
  state: "active" | "paused" | "human_handover";
  changedAt: string | null;
  reason: string | null;
};

export default function AutomationSettings({
  globallyEnabled,
}: {
  globallyEnabled: boolean;
}) {
  const [search, setSearch] = useState("");
  const [conversationId, setConversationId] = useState("");
  const [leadId, setLeadId] = useState("");
  const resource = useAccountResource<ConversationPage>(
    `${conversationsPath}?${new URLSearchParams({ q: search, limit: "20" })}`,
  );
  const conversations = resource.query?.data?.items ?? [];
  const selected = conversations.find((item) => item.id === conversationId);
  const leads = selected?.leads ?? [];
  function filter(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const query = String(
      new FormData(event.currentTarget).get("search") ?? "",
    ).trim();
    if (search !== query) {
      setSearch(query);
      setConversationId("");
      setLeadId("");
    }
  }
  return (
    <AccountCard
      title="WhatsApp automation"
      icon={<Bot size={19} />}
      description={
        globallyEnabled
          ? "Automation is enabled at the environment level."
          : "Automation is disabled at the environment level. You can record a pause or human handover for a conversation."
      }
    >
      <div className="space-y-4">
        <form className="flex flex-wrap items-end gap-2" onSubmit={filter}>
          <div className="min-w-0 flex-1">
            <Field title="Find a conversation">
              <input
                name="search"
                type="search"
                maxLength={100}
                className={inputClass}
                placeholder="Name, number or enquiry"
              />
            </Field>
          </div>
          <button className={secondaryButton} type="submit">
            Search
          </button>
        </form>
        {!!resource.query?.error && !conversations.length && (
          <AccountLoadError
            error={resource.query.error}
            retry={resource.refresh}
          />
        )}
        {!resource.query && <AccountLoading title="Loading conversations" />}
        {resource.query?.data && !conversations.length && (
          <p className="account-muted text-sm">No conversations match.</p>
        )}
        {!!conversations.length && (
          <div className="grid gap-4 sm:grid-cols-2">
            <Field title="Conversation">
              <select
                className={inputClass}
                value={selected?.id ?? ""}
                onChange={(event) => {
                  const id = event.target.value;
                  const choices =
                    conversations.find((item) => item.id === id)?.leads ?? [];
                  setConversationId(id);
                  setLeadId(choices.length === 1 ? choices[0].id : "");
                }}
              >
                <option value="">Choose a conversation</option>
                {conversations.map((item) => (
                  <option value={item.id} key={item.id}>
                    {item.customerDisplayName ??
                      item.verifiedPhone ??
                      "Unknown sender"}
                  </option>
                ))}
              </select>
            </Field>
            {selected && (
              <Field title="Associated CRM lead">
                <select
                  className={inputClass}
                  value={leadId}
                  onChange={(event) => setLeadId(event.target.value)}
                  disabled={!leads.length}
                >
                  <option value="">
                    {leads.length ? "Choose a lead" : "No linked CRM lead"}
                  </option>
                  {leads.map((lead) => (
                    <option key={lead.id} value={lead.id}>
                      {lead.propertyInterest ?? "General enquiry"} ·{" "}
                      {lead.id.slice(0, 8)}
                    </option>
                  ))}
                </select>
              </Field>
            )}
          </div>
        )}
        {selected && leadId && leads.some((item) => item.id === leadId) && (
          <ConversationAutomation
            conversationId={selected.id}
            leadId={leadId}
            key={`${selected.id}:${leadId}`}
          />
        )}
      </div>
    </AccountCard>
  );
}

function ConversationAutomation({
  conversationId,
  leadId,
}: {
  conversationId: string;
  leadId: string;
}) {
  const path = `${conversationsPath}/${conversationId}/automation`;
  const resource = useAccountResource<AutomationState>(
    `${path}?${new URLSearchParams({ leadId })}`,
  );
  const current = resource.query?.data;
  const { format } = useWorkspacePreferences();
  const action = useInboxAction();
  const [reason, setReason] = useState("");
  const [state, setState] = useState<"paused" | "human_handover">("paused");
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void action.run(
      (signal) =>
        crmRequest<AutomationState>(path, {
          method: "PATCH",
          signal,
          body: JSON.stringify({ leadId, state, reason }),
        }),
      () => {
        setReason("");
        resource.refresh();
        return "Conversation automation updated.";
      },
    );
  }
  if (!current)
    return resource.query?.error ? (
      <AccountLoadError error={resource.query.error} retry={resource.refresh} />
    ) : (
      <AccountLoading title="Loading conversation automation" />
    );

  return (
    <form className="account-inset space-y-3 rounded-lg p-4" onSubmit={submit}>
      <p className="text-sm font-semibold">
        Current state · {label(current.state)}
      </p>
      {current.changedAt && (
        <p className="account-muted text-xs">
          Updated {format.dateTime(current.changedAt)}
          {current.reason ? ` · ${current.reason}` : ""}
        </p>
      )}
      <div className="grid gap-3 sm:grid-cols-2">
        <Field title="Set state">
          <select
            className={inputClass}
            value={state}
            disabled={action.busy}
            onChange={(event) =>
              setState(
                event.target.value === "human_handover"
                  ? "human_handover"
                  : "paused",
              )
            }
          >
            <option value="paused">Paused</option>
            <option value="human_handover">Human handover</option>
          </select>
        </Field>
        <Field title="Reason">
          <input
            className={inputClass}
            required
            maxLength={200}
            value={reason}
            onChange={(event) => setReason(event.target.value)}
            disabled={action.busy}
          />
        </Field>
      </div>
      <button
        type="submit"
        className={primaryButton}
        disabled={action.busy || !reason.trim()}
      >
        {action.busy ? "Saving…" : "Save automation state"}
      </button>
      <AccountFeedback error={action.error} notice={action.notice} />
    </form>
  );
}
