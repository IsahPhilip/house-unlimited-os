"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { ReactNode } from "react";

import { CrmRequestError, crmRequest } from "@/lib/crm";
import { inboxIntervals, pollInbox } from "@/lib/inbox-polling";
import type { PollStatus } from "@/lib/inbox-polling";
import { conversationsPath, unreadLabel } from "@/lib/whatsapp-inbox";
import type { UnreadCounts } from "@/lib/whatsapp-inbox";

export function useInboxPolling(
  interval: number,
  enabled: boolean,
  revision: number,
  run: (signal: AbortSignal) => Promise<void>,
  onError: (error: unknown, retrying: boolean) => void,
) {
  const callbacks = useRef({ run, onError });
  const [status, setStatus] = useState<PollStatus>("idle");
  useLayoutEffect(() => {
    callbacks.current = { run, onError };
  }, [run, onError]);
  useLayoutEffect(() => {
    if (!enabled) return;
    return pollInbox({
      interval,
      run: (signal) => callbacks.current.run(signal),
      onError: (error, retrying) => callbacks.current.onError(error, retrying),
      onStatus: setStatus,
    });
  }, [interval, enabled, revision]);
  return enabled ? status : "idle";
}

export function useCrmQuery<T>(
  path: string | null,
  revision: number,
  {
    interval,
    enabled = true,
    once = false,
    scope = "",
  }: {
    interval: number;
    enabled?: boolean;
    once?: boolean;
    scope?: string;
  },
) {
  const request = useMemo(
    () => ({ path, revision, scope }),
    [path, revision, scope],
  );
  const [result, setResult] = useState<{
    request: typeof request;
    data?: T;
    error?: unknown;
  }>();
  const [status, setStatus] = useState<PollStatus>("idle");
  const completed = useRef<typeof request | null>(null);
  const matching =
    result?.request.path === path && result.request.scope === scope;
  if (result && !matching) setResult(undefined);
  useLayoutEffect(() => {
    if (!request.path || !enabled || (once && completed.current === request))
      return;
    const path = request.path;
    return pollInbox({
      interval,
      once,
      run: async (signal) => {
        const data = await crmRequest<T>(path, { signal });
        signal.throwIfAborted();
        if (once) completed.current = request;
        setResult({ request, data });
      },
      onError: (error, retrying) =>
        setResult((current) => ({
          request,
          error,
          data:
            retrying &&
            current?.request.path === path &&
            current.request.scope === request.scope
              ? current.data
              : undefined,
        })),
      onStatus: setStatus,
    });
  }, [request, interval, enabled, once]);
  return matching
    ? { ...result, status }
    : path && status === "offline"
      ? { data: undefined, error: undefined, status }
      : undefined;
}

export function SyncStatus({
  status,
  stale,
}: {
  status?: PollStatus;
  stale?: boolean;
}) {
  const message =
    status === "offline"
      ? "Offline · Showing last available data"
      : status === "reconnecting" || stale
        ? "Reconnecting · Data may be out of date"
        : null;
  return (
    message && (
      <p role="status" className="px-4 py-1 text-xs text-gray-600">
        {message}
      </p>
    )
  );
}

export function isAccessError(error: unknown) {
  return (
    error instanceof CrmRequestError && [401, 403, 404].includes(error.status)
  );
}

export function inboxError(error: unknown) {
  if (error instanceof CrmRequestError) {
    if (error.status === 401) return "Your session expired. Sign in again.";
    if (error.status === 403)
      return "You no longer have permission to do this.";
    if (error.status === 404) return "This item is no longer available to you.";
    if (error.status >= 500) return "The service is unavailable. Try again.";
    return error.message;
  }
  return "Could not reach the service. Check your connection and try again.";
}

const UnreadContext = createContext<{
  unread: number;
  setUnread: (unread: number) => void;
  refresh: () => void;
  watchConversation: (id: string, nearLatest: boolean) => void;
}>({
  unread: 0,
  setUnread: () => {},
  refresh: () => {},
  watchConversation: () => {},
});

type UnreadSnapshot = UnreadCounts & {
  notifications?: {
    asOf: string;
    items: { id: string; conversationId: string; receivedAt: string }[];
  };
};

export function WhatsAppUnreadProvider({
  enabled,
  notificationsEnabled = true,
  children,
}: {
  enabled: boolean;
  notificationsEnabled?: boolean;
  children: ReactNode;
}) {
  const [revision, setRevision] = useState(0);
  const [unread, setUnread] = useState(0);
  const [toast, setToast] = useState<{ count: number }>();
  const baseline = useRef("");
  const since = useRef("");
  const seen = useRef(new Map<string, number>());
  const watching = useRef<string | null>(null);
  const refresh = useCallback(() => setRevision((value) => value + 1), []);
  const watchConversation = useCallback((id: string, nearLatest: boolean) => {
    if (nearLatest) watching.current = id;
    else if (watching.current === id) watching.current = null;
  }, []);
  useInboxPolling(
    inboxIntervals.unread,
    enabled,
    revision * 2 + Number(notificationsEnabled),
    async (signal) => {
      const query = new URLSearchParams();
      if (notificationsEnabled) query.set("notifications", "true");
      if (notificationsEnabled && since.current) query.set("since", since.current);
      const result = await crmRequest<UnreadSnapshot>(
        `${conversationsPath}/unread-count?${query}`,
        { signal },
      );
      signal.throwIfAborted();
      setUnread(result.unreadMessages);
      if (!notificationsEnabled || !result.notifications) {
        baseline.current = "";
        since.current = "";
        seen.current.clear();
        return;
      }
      const { asOf, items } = result.notifications;
      if (!baseline.current) baseline.current = asOf;
      let count = 0;
      for (const item of items) {
        if (seen.current.has(item.id)) continue;
        seen.current.set(item.id, Date.parse(item.receivedAt));
        if (item.conversationId !== watching.current) count++;
      }
      // Recheck a bounded window for transactions that committed after a prior snapshot.
      const cutoff = new Date(Date.parse(asOf) - 600_000).toISOString();
      since.current =
        Date.parse(cutoff) > Date.parse(baseline.current)
          ? cutoff
          : baseline.current;
      for (const [id, timestamp] of seen.current) {
        if (timestamp < Date.parse(since.current)) seen.current.delete(id);
      }
      if (count) setToast({ count });
    },
    (_error, retrying) => {
      if (!retrying) {
        setUnread(0);
        setToast(undefined);
        seen.current.clear();
      }
    },
  );
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(undefined), 6_000);
    return () => clearTimeout(timer);
  }, [toast]);
  const value = useMemo(
    () => ({
      unread: enabled ? unread : 0,
      setUnread,
      refresh,
      watchConversation,
    }),
    [enabled, unread, refresh, watchConversation],
  );
  return (
    <UnreadContext.Provider value={value}>
      {children}
      <div aria-live="polite" aria-atomic="true">
        {enabled && notificationsEnabled && toast && (
          <p
            role="status"
            className="fixed bottom-4 right-4 z-50 max-w-[calc(100vw-2rem)] rounded-lg border border-teal-100 bg-white px-4 py-3 text-sm font-medium text-[#005555] shadow-lg"
          >
            {toast.count === 1
              ? "New WhatsApp message received"
              : `${toast.count} new WhatsApp messages received`}
          </p>
        )}
      </div>
    </UnreadContext.Provider>
  );
}

export function useWhatsAppUnread() {
  return useContext(UnreadContext);
}

export function InboxUnreadBadge() {
  const { unread } = useWhatsAppUnread();
  if (!unread) return null;
  return (
    <span className="ml-auto rounded-full bg-white px-2 py-0.5 text-xs font-bold tabular-nums text-[#005555]">
      <span aria-hidden="true">{unread > 99 ? "99+" : unread}</span>
      <span className="sr-only">{unreadLabel(unread)}</span>
    </span>
  );
}
