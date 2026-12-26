"use client";

import { useWorkspacePreferences } from "@/components/account/workspace-preferences";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { ChevronUp, CheckCheck } from "lucide-react";

import {
  ErrorMessage,
  primaryButton,
  secondaryButton,
} from "@/components/crm/crm-ui";
import { crmRequest } from "@/lib/crm";
import { inboxIntervals } from "@/lib/inbox-polling";
import {
  conversationsPath,
  deliveryLabels,
  historyPath,
  mergeMessages,
  messageReadIds,
  messageSyncPath,
} from "@/lib/whatsapp-inbox";
import type {
  KnownMessage,
  Message,
  MessagePage,
  MessageSync,
  ReadResult,
} from "@/lib/whatsapp-inbox";
import {
  inboxError,
  isAccessError,
  SyncStatus,
  useCrmQuery,
  useInboxPolling,
  useWhatsAppUnread,
} from "./inbox-data";
import {
  EmptyState,
  LoadError,
  LoadingRows,
  MessageContent,
  useInboxAction,
} from "./inbox-ui";
import { useInboxWorkspace } from "./inbox-workspace";

export default function MessageHistory({
  conversationId,
  active,
  refreshRevision,
  onAccessError,
  onScopeChange,
}: {
  conversationId: string;
  active: boolean;
  refreshRevision: number;
  onAccessError: (error: unknown) => void;
  onScopeChange: () => void;
}) {
  const [revision, setRevision] = useState(0);
  const result = useCrmQuery<MessagePage>(
    historyPath(conversationId),
    revision,
    { interval: inboxIntervals.messages, enabled: active, once: true },
  );

  useEffect(() => {
    if (isAccessError(result?.error)) onAccessError(result?.error);
  }, [result?.error, onAccessError]);

  if (result?.error)
    return (
      <LoadError
        error={result.error}
        retry={() => setRevision((value) => value + 1)}
      />
    );
  if (!result?.data)
    return (
      <>
        <SyncStatus status={result?.status} />
        <LoadingRows label="Loading message history" />
      </>
    );
  return (
    <LoadedHistory
      conversationId={conversationId}
      initial={result.data}
      active={active}
      refreshRevision={refreshRevision}
      onAccessError={onAccessError}
      onScopeChange={onScopeChange}
    />
  );
}

function LoadedHistory({
  conversationId,
  initial,
  active,
  refreshRevision,
  onAccessError,
  onScopeChange,
}: {
  conversationId: string;
  initial: MessagePage;
  active: boolean;
  refreshRevision: number;
  onAccessError: (error: unknown) => void;
  onScopeChange: () => void;
}) {
  const { format } = useWorkspacePreferences();
  const [messages, setMessages] = useState(initial.items);
  const [cursor, setCursor] = useState(initial.nextCursor);
  const [selected, setSelected] = useState<ReadonlySet<string>>(
    () => new Set(),
  );
  const { refresh } = useInboxWorkspace();
  const { setUnread, watchConversation } = useWhatsAppUnread();
  const older = useInboxAction(onAccessError);
  const read = useInboxAction((error) => {
    if (isAccessError(error)) onScopeChange();
  });
  const scroll = useRef<HTMLDivElement>(null);
  const anchor = useRef<{ id: string; top: number } | "bottom" | null>(null);
  const liveCursor = useRef(initial.syncCursor ?? null);
  const [hasNewMessages, setHasNewMessages] = useState(false);
  const [syncError, setSyncError] = useState<unknown>();
  const opened = useRef(false);
  const ids = messageReadIds(selected, messages);

  function isNearLatest() {
    const panel = scroll.current;
    return (
      !!panel &&
      panel.clientHeight > 0 &&
      panel.scrollHeight - panel.scrollTop - panel.clientHeight <= 64
    );
  }

  function preservePosition(follow = false) {
    const panel = scroll.current;
    if (!panel?.clientHeight) return;
    if (follow && isNearLatest()) {
      anchor.current = "bottom";
      return;
    }
    const top = panel.getBoundingClientRect().top;
    const first = [
      ...panel.querySelectorAll<HTMLElement>("[data-message-id]"),
    ].find((item) => item.getBoundingClientRect().bottom > top);
    anchor.current = first?.dataset.messageId
      ? { id: first.dataset.messageId, top: first.getBoundingClientRect().top }
      : null;
  }

  useLayoutEffect(() => {
    const panel = scroll.current;
    if (!panel || !active || !panel.clientHeight) return;
    if (anchor.current === "bottom" || !opened.current) {
      panel.scrollTop = panel.scrollHeight;
      opened.current = true;
    } else if (anchor.current) {
      const item = panel.querySelector<HTMLElement>(
        `[data-message-id="${CSS.escape(anchor.current.id)}"]`,
      );
      if (item)
        panel.scrollTop +=
          item.getBoundingClientRect().top - anchor.current.top;
    }
    anchor.current = null;
  }, [messages, active]);

  useLayoutEffect(() => {
    if (!active) return;
    const panel = scroll.current;
    const updateWatch = () => {
      const near = isNearLatest();
      watchConversation(conversationId, near);
      if (near) setHasNewMessages(false);
    };
    panel?.addEventListener("scroll", updateWatch, { passive: true });
    window.addEventListener("resize", updateWatch);
    updateWatch();
    return () => {
      panel?.removeEventListener("scroll", updateWatch);
      window.removeEventListener("resize", updateWatch);
      watchConversation(conversationId, false);
    };
  }, [conversationId, active, watchConversation]);

  const status = useInboxPolling(
    inboxIntervals.messages,
    active && !older.busy && !read.busy,
    refreshRevision,
    async (signal) => {
      const cached = messages.map(({ id }) => id);
      const previousIds = new Set(cached);
      const confirmed = new Map<string, KnownMessage>();
      function confirm(ids: string[], known: KnownMessage[]) {
        for (const message of known) confirmed.set(message.id, message);
        const allowed = new Set(known.map(({ id }) => id));
        const revoked = new Set(ids.filter((id) => !allowed.has(id)));
        if (!revoked.size) return;
        preservePosition();
        setMessages((current) => current.filter(({ id }) => !revoked.has(id)));
        setSelected(
          (current) => new Set([...current].filter((id) => !revoked.has(id))),
        );
      }
      const incoming = new Map<string, Message>();
      let next = liveCursor.current;
      let more = true;
      let pages = 0;
      // Bound work per poll even if many pages arrived while the inbox was closed.
      while (pages < 5 && more) {
        const checking = pages === 0 ? cached.slice(0, 100) : [];
        const update = await crmRequest<MessageSync>(
          messageSyncPath(conversationId, next, checking),
          { signal },
        );
        confirm(checking, update.known);
        for (const message of update.items) incoming.set(message.id, message);
        next = update.cursor;
        more = update.hasMore;
        pages++;
      }
      // A multi-page response spans snapshots. Check the combined set after catching up.
      const recheck =
        pages > 1
          ? [...new Set([...cached, ...incoming.keys()])]
          : cached.slice(100);
      if (pages > 1) confirmed.clear();
      for (let index = 0; index < recheck.length; index += 100) {
        const checking = recheck.slice(index, index + 100);
        const update = await crmRequest<MessageSync>(
          messageSyncPath(conversationId, null, checking, true),
          { signal },
        );
        confirm(checking, update.known);
      }
      signal.throwIfAborted();
      liveCursor.current = next;
      setSyncError(undefined);
      function applyMetadata(message: Message, actual: KnownMessage) {
        if (
          message.readAt === actual.readAt &&
          message.leadId === actual.leadId &&
          message.processingStatus === actual.processingStatus
        )
          return message;
        return {
          ...message,
          ...actual,
          read: message.direction === "outbound" || actual.readAt !== null,
          processingStatus: actual.processingStatus,
        };
      }
      const checked = messages.flatMap((message) => {
        const actual = confirmed.get(message.id);
        return actual ? [applyMetadata(message, actual)] : [];
      });
      const updates = [...incoming.values()].flatMap((message) => {
        const actual = confirmed.get(message.id);
        if (actual) return [applyMetadata(message, actual)];
        return pages === 1 && !previousIds.has(message.id) ? [message] : [];
      });
      if (
        updates.length ||
        checked.length !== messages.length ||
        checked.some((item, index) => item !== messages[index])
      ) {
        const hasNew = updates.some(({ id }) => !previousIds.has(id));
        if (hasNew && !isNearLatest()) setHasNewMessages(true);
        preservePosition(hasNew);
        setMessages(mergeMessages(checked, updates));
      }
      if (checked.length !== messages.length) onScopeChange();
      setSelected((current) => {
        const remaining = [...current].filter(
          (id) => confirmed.has(id) && !confirmed.get(id)?.readAt,
        );
        return remaining.length === current.size ? current : new Set(remaining);
      });
    },
    (error, retrying) => {
      if (!retrying) {
        setMessages([]);
        setCursor(null);
        setSelected(new Set());
        setSyncError(error);
        onAccessError(error);
      }
    },
  );

  function loadOlder() {
    if (!cursor) return;
    void older.run(
      (signal) =>
        crmRequest<MessagePage>(historyPath(conversationId, cursor), {
          signal,
        }),
      (page) => {
        preservePosition();
        setMessages((current) => mergeMessages(current, page.items));
        setCursor(page.nextCursor);
      },
    );
  }

  function markRead() {
    if (!ids.length) return;
    void read.run(
      (signal) =>
        crmRequest<ReadResult>(`${conversationsPath}/${conversationId}/read`, {
          method: "PATCH",
          body: JSON.stringify({ messageIds: ids }),
          signal,
        }),
      ({ totals }) => {
        const updated = new Set(ids);
        setMessages((current) =>
          current.map((message) =>
            updated.has(message.id) ? { ...message, read: true } : message,
          ),
        );
        setSelected(new Set());
        setUnread(totals.unreadMessages);
        refresh();
        return ids.length === 1
          ? "Message marked as read."
          : `${ids.length} messages marked as read.`;
      },
    );
  }

  return (
    <>
      <div
        ref={scroll}
        aria-label="Message timeline"
        tabIndex={0}
        className="min-h-0 grow overflow-y-auto bg-[#f3f7f7] px-4 py-4 [overflow-anchor:none] focus-visible:outline-[#005555]"
      >
        {cursor && (
          <div className="mb-4 text-center">
            <button
              type="button"
              className={secondaryButton}
              disabled={older.busy}
              onClick={loadOlder}
            >
              <ChevronUp size={15} aria-hidden="true" />{" "}
              {older.busy ? "Loading earlier messages…" : "Load older messages"}
            </button>
            {!!older.error && (
              <div className="mt-2">
                <ErrorMessage message={inboxError(older.error)} />
              </div>
            )}
          </div>
        )}
        {messages.length === 0 ? (
          <EmptyState title="No messages in this conversation" />
        ) : (
          <ol className="space-y-3">
            {messages.map((message, index) => {
              const outbound = message.direction === "outbound";
              const day = format.dateOnly(message.providerTimestamp);
              const previous = messages[index - 1];
              const newDay =
                !previous ||
                day !== format.dateOnly(previous.providerTimestamp);
              return (
                <li key={message.id} data-message-id={message.id}>
                  {newDay && (
                    <p className="my-4 flex items-center gap-3 text-xs text-gray-600 before:h-px before:grow before:bg-gray-200 after:h-px after:grow after:bg-gray-200">
                      {day}
                    </p>
                  )}
                  <article
                    className={`flex items-start gap-2 ${outbound ? "justify-end" : ""}`}
                  >
                    {!outbound && !message.read ? (
                      <label className="mt-3.5 grid size-5 shrink-0 place-items-center">
                        <input
                          type="checkbox"
                          aria-label={`Select unread message ${index + 1}`}
                          checked={selected.has(message.id)}
                          disabled={
                            read.busy ||
                            (selected.size >= 100 && !selected.has(message.id))
                          }
                          className="size-4 accent-[#005555]"
                          onChange={(event) => {
                            const checked = event.target.checked;
                            setSelected((current) => {
                              const next = new Set(current);
                              if (checked) next.add(message.id);
                              else next.delete(message.id);
                              return next;
                            });
                          }}
                        />
                      </label>
                    ) : !outbound ? (
                      <span aria-hidden="true" className="size-5 shrink-0" />
                    ) : null}
                    <div
                      className={`min-w-0 max-w-full rounded-lg border p-3 shadow-xs sm:max-w-[90%] ${outbound ? "border-teal-100 bg-teal-50" : "border-gray-200 bg-white"}`}
                    >
                      {outbound && (
                        <p className="mb-1 text-xs font-semibold text-[#005555]">
                          {message.origin === "automation"
                            ? "Automated reply"
                            : "Staff reply"}
                          {message.mode === "mock"
                            ? " · Simulated"
                            : " · Meta test"}
                        </p>
                      )}
                      <MessageContent message={message} />
                      <div className="mt-2 flex flex-wrap items-center gap-2 text-[11px] text-gray-600">
                        <time
                          dateTime={message.providerTimestamp}
                          title={format.dateTime(message.providerTimestamp)}
                        >
                          {format.timeOnly(message.providerTimestamp)}
                        </time>
                        {outbound && message.deliveryStatus && (
                          <span className="font-semibold text-[#005555]">
                            {deliveryLabels[message.deliveryStatus]}
                          </span>
                        )}
                        {!outbound && !message.read && (
                          <span className="font-semibold text-[#005555]">
                            Unread
                          </span>
                        )}
                        {message.processingStatus === "needs_review" && (
                          <span className="font-medium text-amber-800">
                            Needs review
                          </span>
                        )}
                      </div>
                    </div>
                  </article>
                </li>
              );
            })}
          </ol>
        )}
      </div>
      {hasNewMessages && (
        <button
          type="button"
          className={`${secondaryButton} m-2 self-center`}
          onClick={() => {
            if (scroll.current)
              scroll.current.scrollTop = scroll.current.scrollHeight;
            setHasNewMessages(false);
          }}
        >
          New messages · Jump to latest
        </button>
      )}
      <SyncStatus status={status} />
      <div className="space-y-2 border-t border-gray-200 bg-white px-4 py-3">
        {!!syncError && <ErrorMessage message={inboxError(syncError)} />}
        {!!read.error && <ErrorMessage message={inboxError(read.error)} />}
        {read.notice && (
          <p role="status" className="text-xs font-medium text-[#005555]">
            {read.notice}
          </p>
        )}
        <button
          type="button"
          className={ids.length ? primaryButton : secondaryButton}
          onClick={markRead}
          disabled={read.busy || !ids.length}
        >
          <CheckCheck size={16} aria-hidden="true" />{" "}
          {read.busy
            ? "Marking as read…"
            : ids.length
              ? `Mark selected as read (${ids.length})`
              : "Mark selected as read"}
        </button>
      </div>
    </>
  );
}
