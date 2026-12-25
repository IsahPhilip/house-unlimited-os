"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import type { ReactNode } from "react";

import { CrmRequestError, crmRequest } from "@/lib/crm";
import { conversationsPath, unreadLabel } from "@/lib/whatsapp-inbox";
import type { UnreadCounts } from "@/lib/whatsapp-inbox";

export function useCrmQuery<T>(path: string | null, revision = 0) {
  const request = useMemo(() => ({ path, revision }), [path, revision]);
  const [result, setResult] = useState<{
    request: typeof request;
    data?: T;
    error?: unknown;
  }>();
  useEffect(() => {
    if (!request.path) return;
    const controller = new AbortController();
    crmRequest<T>(request.path, { signal: controller.signal }).then(
      (data) => {
        if (!controller.signal.aborted) setResult({ request, data });
      },
      (error: unknown) => {
        if (!controller.signal.aborted) setResult({ request, error });
      },
    );
    return () => controller.abort();
  }, [request]);
  return path && result?.request === request ? result : undefined;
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

const UnreadContext = createContext<{ unread: number; refresh: () => void }>({
  unread: 0,
  refresh: () => {},
});

export function WhatsAppUnreadProvider({
  enabled,
  children,
}: {
  enabled: boolean;
  children: ReactNode;
}) {
  const [revision, setRevision] = useState(0);
  const refresh = useCallback(() => setRevision((value) => value + 1), []);
  const counts = useCrmQuery<UnreadCounts>(
    enabled ? `${conversationsPath}/unread-count` : null,
    revision,
  );
  return (
    <UnreadContext.Provider
      value={{ unread: counts?.data?.unreadMessages ?? 0, refresh }}
    >
      {children}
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
