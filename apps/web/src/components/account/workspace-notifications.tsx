"use client";

import { useEffect, useRef, useState } from "react";
import { Bell } from "lucide-react";
import { useInboxPolling } from "@/components/whatsapp/inbox-data";
import { accountPath } from "@/lib/account";
import { crmRequest } from "@/lib/crm";

type Notice = {
  id: string;
  kind: "newLead" | "assignment" | "followUp";
  at: string;
};
const labels = {
  newLead: ["New lead available", "new leads available"],
  assignment: ["Lead assigned to you", "leads assigned to you"],
  followUp: ["Follow-up due", "follow-ups due"],
} as const;

export function WorkspaceNotifications() {
  const first = useRef("");
  const since = useRef("");
  const seen = useRef(new Map<string, number>());
  const [notices, setNotices] = useState<string[]>([]);
  useInboxPolling(
    15_000,
    true,
    0,
    async (signal) => {
      const query = since.current
        ? `?${new URLSearchParams({ since: since.current })}`
        : "";
      const { asOf, items } = await crmRequest<{
        asOf: string;
        items: Notice[];
      }>(`${accountPath}/notifications${query}`, { signal });
      signal.throwIfAborted();
      if (!first.current) first.current = asOf;
      const counts = { newLead: 0, assignment: 0, followUp: 0 };
      for (const item of items) {
        if (seen.current.has(item.id)) continue;
        seen.current.set(item.id, Date.parse(item.at));
        counts[item.kind]++;
      }
      // Overlap snapshots briefly to include changes committed during a previous request.
      const threshold = Math.max(
        Date.parse(first.current),
        Date.parse(asOf) - 90_000,
      );
      since.current = new Date(threshold).toISOString();
      for (const [id, at] of seen.current)
        if (at < threshold) seen.current.delete(id);
      const fresh = (Object.keys(counts) as Notice["kind"][]).flatMap(
        (kind) => {
          const count = counts[kind];
          return count === 0
            ? []
            : [count === 1 ? labels[kind][0] : `${count} ${labels[kind][1]}`];
        },
      );
      if (fresh.length) setNotices(fresh);
    },
    (_error, retrying) => {
      if (!retrying) setNotices([]);
    },
  );
  useEffect(() => {
    if (!notices.length) return;
    const timer = setTimeout(() => setNotices([]), 7_000);
    return () => clearTimeout(timer);
  }, [notices]);
  return (
    <div aria-live="polite" aria-atomic="true">
      {!!notices.length && (
        <div className="account-card fixed right-4 top-20 z-40 flex max-w-[calc(100vw-2rem)] items-start gap-3 px-4 py-3 shadow-lg">
          <Bell
            size={17}
            aria-hidden="true"
            className="account-accent mt-0.5 shrink-0"
          />
          <ul className="space-y-1 text-sm font-medium">
            {notices.map((text) => (
              <li key={text}>{text}</li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
