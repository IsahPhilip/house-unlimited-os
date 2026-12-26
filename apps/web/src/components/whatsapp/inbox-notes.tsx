"use client";

import { useWorkspacePreferences } from "@/components/account/workspace-preferences";

import { useEffect, useState } from "react";
import type { FormEvent, RefObject } from "react";
import { StickyNote } from "lucide-react";

import {
  ErrorMessage,
  inputClass,
  primaryButton,
} from "@/components/crm/crm-ui";
import { crmRequest } from "@/lib/crm";
import { inboxIntervals } from "@/lib/inbox-polling";
import type { Paginated } from "@/lib/crm";
import { conversationsPath } from "@/lib/whatsapp-inbox";
import type {
  ConversationDetails,
  InboxNote,
  LeadSummary,
} from "@/lib/whatsapp-inbox";
import {
  inboxError,
  isAccessError,
  SyncStatus,
  useCrmQuery,
} from "./inbox-data";
import {
  EmptyState,
  InboxPager,
  LoadError,
  LoadingRows,
  useInboxAction,
} from "./inbox-ui";
import { useInboxWorkspace } from "./inbox-workspace";

export default function InboxNotes({
  conversation,
  lead,
  active,
  inputRef,
  onAccessError,
  onScopeChange,
}: {
  conversation: ConversationDetails;
  lead?: LeadSummary;
  active: boolean;
  inputRef: RefObject<HTMLTextAreaElement | null>;
  onAccessError: (error: unknown) => void;
  onScopeChange: () => void;
}) {
  const { format: { dateTime: formatDate } } = useWorkspacePreferences();
  const [page, setPage] = useState(1);
  const [revision, setRevision] = useState(0);
  const notesPath = `${conversationsPath}/${conversation.id}/notes`;
  const scope = conversation.leads
    .map(({ id }) => id)
    .sort()
    .join(",");
  const [draftState, setDraftState] = useState<{
    scope: string;
    items: Record<string, string>;
  }>({
    scope,
    items: {},
  });
  if (draftState.scope !== scope) {
    setDraftState({
      scope,
      items: Object.fromEntries(
        conversation.leads.map(({ id }) => [id, draftState.items[id] ?? ""]),
      ),
    });
  }
  const result = useCrmQuery<Paginated<InboxNote>>(
    `${notesPath}?page=${page}`,
    revision,
    { interval: inboxIntervals.notes, enabled: active, scope },
  );
  const action = useInboxAction((error) => {
    if (isAccessError(error)) onScopeChange();
  });
  const { staffId, permissions } = useInboxWorkspace();
  const content = lead ? (draftState.items[lead.id] ?? "") : "";
  const canWrite =
    lead &&
    (permissions.includes("leads:update:all") ||
      (permissions.includes("leads:update:assigned") &&
        lead.assignedTo?.id === staffId));

  useEffect(() => {
    if (isAccessError(result?.error)) onAccessError(result?.error);
  }, [result?.error, onAccessError]);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!lead || !content.trim() || content.length > 4000) return;
    void action.run(
      (signal) =>
        crmRequest<InboxNote>(notesPath, {
          method: "POST",
          body: JSON.stringify({ leadId: lead.id, content: content.trim() }),
          signal,
        }),
      () => {
        setDraftState((current) =>
          current.scope === scope
            ? { ...current, items: { ...current.items, [lead.id]: "" } }
            : current,
        );
        setPage(1);
        setRevision((value) => value + 1);
        return "Internal note saved.";
      },
    );
  }

  return (
    <section aria-label="Internal notes" className="space-y-4 p-4">
      {canWrite && lead ? (
        <form
          onSubmit={submit}
          className="space-y-2 rounded-lg border border-amber-100 bg-[#fffaf0] p-3"
        >
          <label className="block text-sm font-semibold" htmlFor="wa-note">
            Note for {lead.propertyInterest ?? "General enquiry"} ·{" "}
            {lead.id.slice(0, 8)}
          </label>
          <textarea
            ref={inputRef}
            id="wa-note"
            name="content"
            required
            maxLength={4000}
            rows={4}
            value={content}
            disabled={action.busy}
            className={inputClass}
            onChange={(event) => {
              const value = event.target.value;
              setDraftState((current) => ({
                ...current,
                items: { ...current.items, [lead.id]: value },
              }));
            }}
          />
          {!!action.error && (
            <ErrorMessage message={inboxError(action.error)} />
          )}
          <button
            className={primaryButton}
            disabled={action.busy || !content.trim()}
          >
            <StickyNote size={15} aria-hidden="true" />{" "}
            {action.busy ? "Saving…" : "Save internal note"}
          </button>
        </form>
      ) : (
        !lead && (
          <p className="text-sm text-gray-600">
            Link a CRM lead to add an internal note.
          </p>
        )
      )}
      {action.notice && (
        <p role="status" className="text-sm font-medium text-[#005555]">
          {action.notice}
        </p>
      )}
      {!result && <LoadingRows label="Loading notes" />}
      <SyncStatus
        status={result?.status}
        stale={!!result?.data && !!result?.error}
      />
      {!!result?.error && !result?.data && (
        <LoadError
          error={result.error}
          retry={() => setRevision((value) => value + 1)}
        />
      )}
      {result?.data?.items.length === 0 && (
        <EmptyState title="No internal notes yet" />
      )}
      <ul className="space-y-3">
        {result?.data?.items.map((note) => {
          const related = conversation.leads.find(
            ({ id }) => id === note.leadId,
          );
          return (
            <li
              key={note.id}
              className="rounded-lg border border-amber-100 bg-[#fffaf0] p-3"
            >
              <p className="font-medium text-sm [overflow-wrap:anywhere]">
                {note.author?.name ?? "Staff member"}
              </p>
              <p className="text-xs text-gray-600 [overflow-wrap:anywhere]">
                {related?.propertyInterest ?? "General enquiry"} ·{" "}
                {note.leadId.slice(0, 8)} ·{" "}
                <time dateTime={note.createdAt}>
                  {formatDate(note.createdAt)}
                </time>
              </p>
              <p className="mt-2 whitespace-pre-wrap text-sm [overflow-wrap:anywhere]">
                {note.content}
              </p>
            </li>
          );
        })}
      </ul>
      {result?.data && <InboxPager {...result.data} onPage={setPage} />}
    </section>
  );
}
