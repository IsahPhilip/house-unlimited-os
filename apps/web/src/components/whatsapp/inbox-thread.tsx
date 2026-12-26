"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { ArrowLeft, PanelRight, RefreshCw, StickyNote } from "lucide-react";

import { inputClass, secondaryButton } from "@/components/crm/crm-ui";
import { label } from "@/lib/crm";
import { inboxIntervals } from "@/lib/inbox-polling";
import { canReplyToLead, conversationsPath } from "@/lib/whatsapp-inbox";
import type { ConversationDetails } from "@/lib/whatsapp-inbox";
import { isAccessError, SyncStatus, useCrmQuery } from "./inbox-data";
import { useInboxWorkspace } from "./inbox-workspace";
import { Avatar, iconButton, LoadError, LoadingRows } from "./inbox-ui";
import CustomerDetails from "./customer-details";
import MessageHistory from "./message-history";
import InboxNotes from "./inbox-notes";
import ReplyComposer from "./reply-composer";

export default function InboxThread({ id }: { id: string }) {
  const router = useRouter();
  const [revision, setRevision] = useState(0);
  const [rejected, setRejected] = useState<unknown>();
  const [notice, setNotice] = useState("");
  const { refresh, showAccessNotice } = useInboxWorkspace();
  const result = useCrmQuery<ConversationDetails>(
    rejected ? null : `${conversationsPath}/${id}`,
    revision,
    { interval: inboxIntervals.details },
  );
  const error = rejected ?? result?.error;

  useEffect(() => {
    if (isAccessError(error)) {
      showAccessNotice(error);
      router.replace("/whatsapp", { scroll: false });
    }
  }, [error, router, showAccessNotice]);

  function invalidate(message = "") {
    setNotice(message);
    setRejected(undefined);
    setRevision((value) => value + 1);
    refresh();
  }

  const rejectAccess = useCallback((error: unknown) => {
    if (isAccessError(error)) {
      setNotice("");
      setRejected(error);
    }
  }, []);
  const refreshLeadScope = useCallback(() => {
    setRevision((value) => value + 1);
    refresh();
  }, [refresh]);

  if ((error && !result?.data) || rejected)
    return (
      <section aria-label="Conversation unavailable" className="p-4">
        <Link href="/whatsapp" className={secondaryButton}>
          <ArrowLeft size={16} aria-hidden="true" /> Back to conversations
        </Link>
        <LoadError
          error={error}
          retry={isAccessError(error) ? undefined : invalidate}
        />
      </section>
    );

  if (!result?.data)
    return (
      <>
        <SyncStatus status={result?.status} />
        <LoadingRows label="Loading conversation" />
      </>
    );

  return (
    <ThreadContent
      key={id}
      conversation={result.data}
      notice={notice}
      sync={result}
      revision={revision}
      onRefresh={() => invalidate()}
      onAssigned={() => invalidate("Lead assignment updated.")}
      onAccessError={rejectAccess}
      onLeadAccessError={refreshLeadScope}
    />
  );
}

const widePanel = "(min-width: 80rem)";
function subscribeDetails(callback: () => void) {
  const query = window.matchMedia(widePanel);
  query.addEventListener("change", callback);
  return () => query.removeEventListener("change", callback);
}

function ThreadContent({
  conversation,
  notice,
  onRefresh,
  onAssigned,
  onAccessError,
  onLeadAccessError,
  sync,
  revision,
}: {
  conversation: ConversationDetails;
  notice: string;
  onRefresh: () => void;
  onAssigned: () => void;
  onAccessError: (error: unknown) => void;
  onLeadAccessError: () => void;
  sync: {
    status?: Parameters<typeof SyncStatus>[0]["status"];
    error?: unknown;
  };
  revision: number;
}) {
  const [leadId, setLeadId] = useState(conversation.leads[0]?.id ?? "");
  const [section, setSection] = useState<"messages" | "notes">("messages");
  const [notesOpened, setNotesOpened] = useState(false);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [replyRevision, setReplyRevision] = useState(0);
  const { permissions, staffId } = useInboxWorkspace();
  const heading = useRef<HTMLHeadingElement>(null);
  const detailsHeading = useRef<HTMLHeadingElement>(null);
  const detailsToggle = useRef<HTMLButtonElement>(null);
  const notesInput = useRef<HTMLTextAreaElement>(null);
  const lead =
    conversation.leads.find((item) => item.id === leadId) ??
    conversation.leads[0];
  const leadScope = conversation.leads
    .map(({ id }) => id)
    .sort()
    .join(",");
  const detailsVisible = useSyncExternalStore(
    subscribeDetails,
    () => window.matchMedia(widePanel).matches,
    () => false,
  );
  const messagesActive =
    section === "messages" && (!detailsOpen || detailsVisible);
  const name =
    conversation.customerDisplayName ||
    conversation.contact?.name ||
    conversation.verifiedPhone ||
    "Unknown sender";

  useEffect(() => {
    heading.current?.focus({ preventScroll: true });
  }, []);

  function showNotes(focusInput = false) {
    setNotesOpened(true);
    setSection("notes");
    setDetailsOpen(false);
    if (focusInput) requestAnimationFrame(() => notesInput.current?.focus());
  }

  return (
    <div className="grid h-[calc(100dvh-6.5rem)] min-h-[390px] min-w-0 overflow-hidden md:h-full md:min-h-0 xl:grid-cols-[minmax(0,1fr)_minmax(15rem,18rem)]">
      <section
        aria-label="Conversation history"
        className={`min-h-0 min-w-0 flex-col ${detailsOpen ? "hidden xl:flex" : "flex"}`}
      >
        <header className="space-y-3 border-b border-gray-200 bg-white px-4 py-3">
          <div className="flex min-w-0 items-center gap-2.5">
            <Link
              href="/whatsapp"
              scroll={false}
              aria-label="Back to conversations"
              className={`${iconButton} md:hidden`}
            >
              <ArrowLeft size={17} aria-hidden="true" />
            </Link>
            <Avatar name={name} small />
            <h1
              tabIndex={-1}
              ref={heading}
              className="min-w-0 grow text-sm font-bold [overflow-wrap:anywhere] focus-visible:outline-[#005555]"
            >
              {name}
            </h1>
            <button
              type="button"
              className={iconButton}
              onClick={onRefresh}
              aria-label="Refresh conversation"
            >
              <RefreshCw size={15} aria-hidden="true" />
            </button>
            <button
              ref={detailsToggle}
              type="button"
              className={`${iconButton} xl:hidden`}
              aria-label="Customer details"
              aria-expanded={detailsOpen}
              aria-controls="whatsapp-customer-details"
              onClick={() => {
                setDetailsOpen(true);
                requestAnimationFrame(() => detailsHeading.current?.focus());
              }}
            >
              <PanelRight size={17} aria-hidden="true" />
            </button>
          </div>
          {conversation.leads.length > 1 && (
            <label className="flex flex-wrap items-center gap-2 text-xs font-semibold">
              <span>Selected CRM lead</span>
              <select
                value={lead?.id ?? ""}
                onChange={(event) => setLeadId(event.target.value)}
                className={`${inputClass} min-w-0 grow py-2 text-xs`}
              >
                {conversation.leads.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.propertyInterest || "General enquiry"} ·{" "}
                    {label(item.status)} ·{" "}
                    {item.assignedTo?.name ?? "Unassigned"} ·{" "}
                    {item.id.slice(0, 8)}
                  </option>
                ))}
              </select>
            </label>
          )}
          <div className="flex gap-4 text-xs font-semibold">
            <button
              type="button"
              aria-pressed={section === "messages"}
              onClick={() => setSection("messages")}
              className={`border-b-2 pb-1.5 ${section === "messages" ? "border-[#005555] text-[#005555]" : "border-transparent text-gray-600 hover:text-[#005555]"}`}
            >
              Messages
            </button>
            <button
              type="button"
              aria-pressed={section === "notes"}
              onClick={() => showNotes()}
              className={`flex items-center gap-1.5 border-b-2 pb-1.5 ${section === "notes" ? "border-[#005555] text-[#005555]" : "border-transparent text-gray-600 hover:text-[#005555]"}`}
            >
              <StickyNote size={14} aria-hidden="true" /> Internal notes
            </button>
          </div>
        </header>
        <SyncStatus status={sync.status} stale={!!sync.error} />
        {notice && (
          <p
            role="status"
            className="border-b border-teal-100 bg-teal-50 px-4 py-2 text-sm text-[#005555]"
          >
            {notice}
          </p>
        )}
        <div
          className={`min-h-0 grow flex-col ${section === "messages" ? "flex" : "hidden"}`}
        >
          <MessageHistory
            key={leadScope}
            conversationId={conversation.id}
            active={messagesActive}
            refreshRevision={revision + replyRevision}
            onAccessError={onAccessError}
            onScopeChange={onLeadAccessError}
          />
          {lead && canReplyToLead(permissions, staffId, lead) && (
            <ReplyComposer
              key={lead.id}
              conversationId={conversation.id}
              lead={lead}
              active={messagesActive}
              revision={revision}
              onQueued={() => setReplyRevision((value) => value + 1)}
              onScopeChange={onLeadAccessError}
            />
          )}
        </div>
        {notesOpened && (
          <div
            className={`min-h-0 grow overflow-y-auto ${section === "notes" ? "" : "hidden"}`}
          >
            <InboxNotes
              conversation={conversation}
              lead={lead}
              active={section === "notes" && (!detailsOpen || detailsVisible)}
              inputRef={notesInput}
              onAccessError={onAccessError}
              onScopeChange={onLeadAccessError}
            />
          </div>
        )}
      </section>
      <aside
        id="whatsapp-customer-details"
        aria-labelledby="wa-customer-heading"
        className={`min-h-0 min-w-0 overflow-y-auto border-gray-200 bg-white xl:block xl:border-l ${detailsOpen ? "" : "hidden"}`}
      >
        <div className="flex items-center gap-2 border-b border-gray-200 p-4">
          <button
            type="button"
            aria-label="Back to message history"
            className={`${iconButton} xl:hidden`}
            onClick={() => {
              setDetailsOpen(false);
              requestAnimationFrame(() => detailsToggle.current?.focus());
            }}
          >
            <ArrowLeft size={17} aria-hidden="true" />
          </button>
          <h2
            id="wa-customer-heading"
            tabIndex={-1}
            ref={detailsHeading}
            className="text-sm font-semibold"
          >
            Customer details
          </h2>
        </div>
        <CustomerDetails
          conversation={conversation}
          lead={lead}
          revision={revision}
          active={detailsVisible || detailsOpen}
          onAddNote={() => showNotes(true)}
          onAssigned={onAssigned}
          onAccessError={onLeadAccessError}
        />
      </aside>
    </div>
  );
}
