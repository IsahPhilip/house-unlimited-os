"use client";

import { useWorkspacePreferences } from "@/components/account/workspace-preferences";

import Link from "next/link";
import { useSelectedLayoutSegment } from "next/navigation";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import type { ReactNode } from "react";
import { Filter, Inbox, RefreshCw, Search, ShieldCheck } from "lucide-react";

import { inputClass } from "@/components/crm/crm-ui";
import {  label, STATUSES } from "@/lib/crm";
import type { Assignee } from "@/lib/crm";
import { WHATSAPP_REVIEW_PERMISSIONS } from "@/lib/navigation";
import { inboxIntervals } from "@/lib/inbox-polling";
import { conversationListPath, unreadLabel } from "@/lib/whatsapp-inbox";
import type { ConversationPage, InboxFilters } from "@/lib/whatsapp-inbox";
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
} from "./inbox-ui";

type WorkspaceContextValue = {
  staffId: string;
  permissions: readonly string[];
  assignees: ReturnType<typeof useCrmQuery<Assignee[]>>;
  refresh: () => void;
  showAccessNotice: (error: unknown) => void;
};
const WorkspaceContext = createContext<WorkspaceContextValue | null>(null);

export function useInboxWorkspace() {
  const context = useContext(WorkspaceContext);
  if (!context) throw new Error("Inbox workspace context is required");
  return context;
}

export default function InboxWorkspace({
  staffId,
  permissions,
  children,
}: {
  staffId: string;
  permissions: string[];
  children: ReactNode;
}) {
  const active = useSelectedLayoutSegment();
  const [revision, setRevision] = useState(0);
  const [rejected, setRejected] = useState<unknown>();
  const [accessNotice, setAccessNotice] = useState("");
  const { refresh: refreshUnread } = useWhatsAppUnread();
  const assignees = useCrmQuery<Assignee[]>(
    permissions.includes("leads:assign") ? "/leads/assignees" : null,
    0,
    { interval: inboxIntervals.details, once: true },
  );

  const refresh = useCallback(() => {
    setRevision((value) => value + 1);
    refreshUnread();
  }, [refreshUnread]);

  const showAccessNotice = useCallback(
    (error: unknown) => {
      setAccessNotice(inboxError(error));
      refresh();
    },
    [refresh],
  );

  const rejectInbox = useCallback(
    (error: unknown) => {
      setRejected(error);
      refreshUnread();
    },
    [refreshUnread],
  );

  if (rejected)
    return (
      <LoadError
        error={rejected}
        retry={() => {
          setRejected(undefined);
          refresh();
        }}
      />
    );

  return (
    <WorkspaceContext.Provider
      value={{ staffId, permissions, assignees, refresh, showAccessNotice }}
    >
      <div className="grid min-w-0 overflow-hidden rounded-xl border border-gray-200 bg-white shadow-sm md:h-[calc(100dvh-7.5rem)] md:min-h-[420px] md:grid-cols-[minmax(16rem,0.83fr)_minmax(0,2fr)] xl:h-[calc(100dvh-8.5rem)] xl:grid-cols-[minmax(16rem,20rem)_minmax(0,1fr)]">
        <div
          className={`min-h-0 min-w-0 md:block md:border-r md:border-gray-200 ${active ? "hidden" : ""}`}
        >
          {!active && accessNotice && (
            <p
              role="status"
              className="border-b border-gray-200 px-4 py-2 text-sm text-gray-700"
            >
              {accessNotice}
            </p>
          )}
          <ConversationList
            active={active}
            revision={revision}
            onAccessError={rejectInbox}
          />
        </div>
        <div className={`min-h-0 min-w-0 md:block ${active ? "" : "hidden"}`}>
          {children}
        </div>
      </div>
    </WorkspaceContext.Provider>
  );
}

function ConversationList({
  active,
  revision,
  onAccessError,
}: {
  active: string | null;
  revision: number;
  onAccessError: (error: unknown) => void;
}) {
  const { format: { dateTime: formatDate } } = useWorkspacePreferences();
  const { permissions, assignees, refresh } = useInboxWorkspace();
  const [filters, setFilters] = useState<InboxFilters>({
    q: "",
    page: 1,
    view: "all",
    status: "",
    employee: "",
  });
  const [draft, setDraft] = useState("");
  const list = useRef<HTMLUListElement>(null);
  const lastVisitedId = useRef<string | null>(null);
  const previousActive = useRef(active);
  const canReview = permissions.includes("whatsapp:review");
  const reviewRouteAllowed = WHATSAPP_REVIEW_PERMISSIONS.every((permission) =>
    permissions.includes(permission),
  );
  const staffFilter =
    permissions.includes("leads:read:all") &&
    permissions.includes("leads:assign");
  const searchPending = draft.trim() !== filters.q;
  const result = useCrmQuery<ConversationPage>(
    searchPending ? null : conversationListPath(filters),
    revision,
    { interval: inboxIntervals.conversations },
  );
  const page = result?.data;

  useEffect(() => {
    const q = draft.trim();
    const timer = setTimeout(
      () =>
        setFilters((current) =>
          current.q === q ? current : { ...current, q, page: 1 },
        ),
      300,
    );
    return () => clearTimeout(timer);
  }, [draft]);

  useEffect(() => {
    const id = lastVisitedId.current;
    if (previousActive.current && !active && id) {
      list.current
        ?.querySelector<HTMLAnchorElement>(
          `[data-thread-id="${CSS.escape(id)}"]`,
        )
        ?.focus();
    }
    previousActive.current = active;
  }, [active]);

  useEffect(() => {
    if (isAccessError(result?.error)) onAccessError(result?.error);
  }, [result?.error, onAccessError]);

  function changeFilter(next: Partial<InboxFilters>) {
    setFilters((current) => ({
      ...current,
      ...next,
      q: draft.trim(),
      page: 1,
    }));
  }

  return (
    <section
      aria-label="Conversations"
      className="flex h-full min-h-0 min-w-0 flex-col"
    >
      <div className="space-y-3 border-b border-gray-200 px-4 py-4">
        <div className="flex items-center justify-between gap-2">
          <h1 className="flex items-center gap-2 font-semibold">
            <Inbox size={18} className="text-[#005555]" aria-hidden="true" />{" "}
            Conversations
          </h1>
          <button
            type="button"
            className={iconButton}
            aria-label="Refresh conversations"
            onClick={refresh}
          >
            <RefreshCw size={16} aria-hidden="true" />
          </button>
        </div>
        <label className="relative block">
          <span className="sr-only">Search conversations</span>
          <Search
            size={16}
            className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-500"
            aria-hidden="true"
          />
          <input
            type="search"
            value={draft}
            maxLength={100}
            onChange={(event) => setDraft(event.target.value)}
            placeholder="Search conversations"
            className={`${inputClass} pl-9`}
          />
        </label>
        <div className="flex flex-wrap items-center gap-2">
          <label className="min-w-28 grow">
            <span className="sr-only">Conversation view</span>
            <select
              className={`${inputClass} py-2`}
              value={filters.view}
              onChange={(event) => {
                const view = event.target.value as InboxFilters["view"];
                changeFilter({
                  view,
                  ...(view === "mine" || view === "unassigned"
                    ? { employee: "" }
                    : {}),
                });
              }}
            >
              <option value="all">All conversations</option>
              <option value="unread">Unread</option>
              <option value="mine">Assigned to me</option>
              {canReview && <option value="unassigned">Unassigned</option>}
              {canReview && <option value="review">Needs review</option>}
            </select>
          </label>
        </div>
        <details className="text-sm">
          <summary className="w-fit cursor-pointer rounded-md py-1 font-medium text-[#005555]">
            <Filter size={14} className="mr-1 inline" aria-hidden="true" />{" "}
            Filters{filters.status || filters.employee ? " •" : ""}
          </summary>
          <div className="mt-2 space-y-2">
            <label className="block space-y-1 text-xs font-medium">
              Lead status
              <select
                className={`${inputClass} py-2`}
                value={filters.status}
                onChange={(event) =>
                  changeFilter({
                    status: event.target.value as InboxFilters["status"],
                  })
                }
              >
                <option value="">All statuses</option>
                {STATUSES.map((status) => (
                  <option key={status} value={status}>
                    {label(status)}
                  </option>
                ))}
              </select>
            </label>
            {staffFilter && (
              <label className="block space-y-1 text-xs font-medium">
                Assigned employee
                <select
                  className={`${inputClass} py-2`}
                  value={filters.employee}
                  disabled={
                    !assignees?.data ||
                    filters.view === "mine" ||
                    filters.view === "unassigned"
                  }
                  onChange={(event) =>
                    changeFilter({ employee: event.target.value })
                  }
                >
                  <option value="">All employees</option>
                  {assignees?.data?.map((employee) => (
                    <option key={employee.id} value={employee.id}>
                      {employee.name}
                    </option>
                  ))}
                </select>
                {!!assignees?.error && (
                  <span className="block text-[#D80000]">
                    Employees could not be loaded.
                  </span>
                )}
              </label>
            )}
          </div>
        </details>
        {reviewRouteAllowed && (
          <Link
            href="/whatsapp/review"
            className="inline-flex items-center gap-1.5 text-sm font-medium text-[#005555] hover:underline"
          >
            <ShieldCheck size={15} aria-hidden="true" /> Open review queue
          </Link>
        )}
      </div>
      <div className="min-h-0 grow md:overflow-y-auto">
        {!result && <LoadingRows label="Loading conversations" />}
        <SyncStatus status={result?.status} stale={!!page && !!result?.error} />
        {!!result?.error && !page && (
          <LoadError error={result.error} retry={refresh} />
        )}
        {page?.items.length === 0 && (
          <EmptyState
            title={
              searchPending ||
              filters.q ||
              filters.view !== "all" ||
              filters.status ||
              filters.employee
                ? "No conversations match"
                : "No conversations yet"
            }
          />
        )}
        {page?.items.length ? (
          <ul ref={list} className="divide-y divide-gray-100">
            {page.items.map((conversation) => {
              const name =
                conversation.customerDisplayName ||
                conversation.verifiedPhone ||
                "Unknown sender";
              const selected = active === conversation.id;
              return (
                <li key={conversation.id}>
                  <Link
                    href={`/whatsapp/${conversation.id}`}
                    data-thread-id={conversation.id}
                    aria-current={selected ? "page" : undefined}
                    onClick={() => {
                      lastVisitedId.current = conversation.id;
                    }}
                    className={`flex min-w-0 items-start gap-3 border-l-2 px-3 py-3.5 focus-visible:outline-2 focus-visible:outline-inset focus-visible:outline-[#005555] ${selected ? "border-[#005555] bg-[#eaf3f3]" : "border-transparent hover:bg-gray-50"}`}
                  >
                    <Avatar name={name} />
                    <div className="min-w-0 grow">
                      <div className="flex items-start justify-between gap-1.5">
                        <span
                          title={name}
                          className="truncate text-sm font-semibold"
                        >
                          {name}
                        </span>
                        {conversation.unreadCount > 0 && (
                          <span
                            className="shrink-0 rounded-full bg-[#005555] px-2 py-0.5 text-xs font-semibold tabular-nums text-white"
                            aria-label={unreadLabel(conversation.unreadCount)}
                          >
                            {conversation.unreadCount > 99
                              ? "99+"
                              : conversation.unreadCount}
                          </span>
                        )}
                      </div>
                      <p className="mt-0.5 truncate text-xs text-gray-600">
                        {conversation.latestMessagePreview}
                      </p>
                      <time
                        dateTime={conversation.latestMessageAt}
                        className="mt-1 block text-[11px] text-gray-500"
                      >
                        {formatDate(conversation.latestMessageAt)}
                      </time>
                    </div>
                  </Link>
                </li>
              );
            })}
          </ul>
        ) : null}
      </div>
      {page && (
        <InboxPager
          {...page}
          onPage={(next) =>
            setFilters((current) => ({ ...current, page: next }))
          }
        />
      )}
    </section>
  );
}
