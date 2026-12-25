"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { ChevronUp, CheckCheck } from "lucide-react";

import {
  ErrorMessage,
  primaryButton,
  secondaryButton,
} from "@/components/crm/crm-ui";
import { crmRequest, formatDate } from "@/lib/crm";
import {
  conversationsPath,
  historyPath,
  messageReadIds,
  prependMessages,
} from "@/lib/whatsapp-inbox";
import type { MessagePage, ReadResult } from "@/lib/whatsapp-inbox";
import { inboxError, isAccessError, useCrmQuery } from "./inbox-data";
import {
  EmptyState,
  LoadError,
  LoadingRows,
  MessageContent,
  useInboxAction,
} from "./inbox-ui";
import { useInboxWorkspace } from "./inbox-workspace";

const dayLabel = new Intl.DateTimeFormat("en-NG", {
  dateStyle: "long",
  timeZone: "Africa/Lagos",
});
const timeLabel = new Intl.DateTimeFormat("en-NG", {
  timeStyle: "short",
  timeZone: "Africa/Lagos",
});

export default function MessageHistory({
  conversationId,
  active,
  onAccessError,
}: {
  conversationId: string;
  active: boolean;
  onAccessError: (error: unknown) => void;
}) {
  const [revision, setRevision] = useState(0);
  const result = useCrmQuery<MessagePage>(
    historyPath(conversationId),
    revision,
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
  if (!result?.data) return <LoadingRows label="Loading message history" />;
  return (
    <LoadedHistory
      conversationId={conversationId}
      initial={result.data}
      active={active}
      onAccessError={onAccessError}
    />
  );
}

function LoadedHistory({
  conversationId,
  initial,
  active,
  onAccessError,
}: {
  conversationId: string;
  initial: MessagePage;
  active: boolean;
  onAccessError: (error: unknown) => void;
}) {
  const [messages, setMessages] = useState(initial.items);
  const [cursor, setCursor] = useState(initial.nextCursor);
  const [selected, setSelected] = useState<ReadonlySet<string>>(
    () => new Set(),
  );
  const { refresh } = useInboxWorkspace();
  const older = useInboxAction(onAccessError);
  const read = useInboxAction(onAccessError);
  const scroll = useRef<HTMLDivElement>(null);
  const anchor = useRef<{ height: number; top: number } | null>(null);
  const opened = useRef(false);
  const ids = messageReadIds(selected, messages);

  useLayoutEffect(() => {
    const panel = scroll.current;
    if (!panel || !active || !panel.clientHeight) return;
    if (anchor.current) {
      panel.scrollTop =
        anchor.current.top + panel.scrollHeight - anchor.current.height;
      anchor.current = null;
    } else if (!opened.current) {
      panel.scrollTop = panel.scrollHeight;
      opened.current = true;
    }
  }, [messages, active]);

  function loadOlder() {
    if (!cursor) return;
    void older.run(
      (signal) =>
        crmRequest<MessagePage>(historyPath(conversationId, cursor), {
          signal,
        }),
      (page) => {
        const panel = scroll.current;
        if (panel?.clientHeight)
          anchor.current = { height: panel.scrollHeight, top: panel.scrollTop };
        setMessages((current) => prependMessages(page.items, current));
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
      () => {
        const updated = new Set(ids);
        setMessages((current) =>
          current.map((message) =>
            updated.has(message.id) ? { ...message, read: true } : message,
          ),
        );
        setSelected(new Set());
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
              const day = dayLabel.format(new Date(message.providerTimestamp));
              const previous = messages[index - 1];
              const newDay =
                !previous ||
                day !== dayLabel.format(new Date(previous.providerTimestamp));
              return (
                <li key={message.id}>
                  {newDay && (
                    <p className="my-4 flex items-center gap-3 text-xs text-gray-600 before:h-px before:grow before:bg-gray-200 after:h-px after:grow after:bg-gray-200">
                      {day}
                    </p>
                  )}
                  <article className="flex items-start gap-2">
                    {!message.read ? (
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
                    ) : (
                      <span aria-hidden="true" className="size-5 shrink-0" />
                    )}
                    <div className="min-w-0 max-w-full rounded-lg border border-gray-200 bg-white p-3 shadow-xs sm:max-w-[90%]">
                      <MessageContent message={message} />
                      <div className="mt-2 flex flex-wrap items-center gap-2 text-[11px] text-gray-600">
                        <time
                          dateTime={message.providerTimestamp}
                          title={formatDate(message.providerTimestamp)}
                        >
                          {timeLabel.format(
                            new Date(message.providerTimestamp),
                          )}
                        </time>
                        {!message.read && (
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
      <div className="space-y-2 border-t border-gray-200 bg-white px-4 py-3">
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
