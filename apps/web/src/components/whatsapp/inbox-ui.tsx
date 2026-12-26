"use client";

import { useLayoutEffect, useRef, useState } from "react";
import {
  AudioLines,
  FileText,
  Image,
  Sticker,
  Video,
  List,
  MessageSquare,
} from "lucide-react";
import type { ReactNode } from "react";

import { ErrorMessage, secondaryButton } from "@/components/crm/crm-ui";
import { label } from "@/lib/crm";
import type { Message } from "@/lib/whatsapp-inbox";
import { inboxError } from "./inbox-data";

export const iconButton =
  "inline-flex size-9 shrink-0 items-center justify-center rounded-lg border border-gray-200 bg-white text-[#005555] hover:bg-[#edf5f5] focus-visible:outline-2 focus-visible:outline-[#005555] disabled:opacity-40";

export function Avatar({
  name,
  small = false,
}: {
  name: string;
  small?: boolean;
}) {
  const initials = name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => Array.from(part)[0])
    .join("")
    .toLocaleUpperCase();
  return (
    <span
      aria-hidden="true"
      className={`grid shrink-0 place-items-center rounded-full bg-[#e4eeee] font-semibold text-[#005555] ${small ? "size-8 text-xs" : "size-10 text-sm"}`}
    >
      {initials || "?"}
    </span>
  );
}

export function LoadingRows({
  label: message,
  count = 3,
}: {
  label: string;
  count?: number;
}) {
  return (
    <div role="status" className="space-y-3 p-4">
      <span className="sr-only">{message}</span>
      {Array.from({ length: count }, (_, i) => (
        <div
          key={i}
          aria-hidden="true"
          className="flex items-center gap-3 rounded-lg border border-gray-100 bg-white p-3"
        >
          <div className="size-9 shrink-0 rounded-full bg-[#e7efef]" />
          <div className="grow space-y-2">
            <div className="h-2.5 w-2/5 rounded bg-gray-200" />
            <div className="h-2 w-3/4 rounded bg-gray-100" />
          </div>
        </div>
      ))}
    </div>
  );
}

export function LoadError({
  error,
  retry,
}: {
  error: unknown;
  retry?: () => void;
}) {
  return (
    <div className="space-y-3 p-4">
      <ErrorMessage message={inboxError(error)} />
      {retry && (
        <button type="button" className={secondaryButton} onClick={retry}>
          Try again
        </button>
      )}
    </div>
  );
}

export function EmptyState({
  title,
  children,
}: {
  title: string;
  children?: ReactNode;
}) {
  return (
    <div className="px-4 py-8 text-center">
      <p className="text-sm font-semibold text-slate-800">{title}</p>
      {children && <div className="mt-2 text-sm text-gray-600">{children}</div>}
    </div>
  );
}

export function InboxPager({
  page,
  limit,
  total,
  onPage,
}: {
  page: number;
  limit: number;
  total: number;
  onPage: (page: number) => void;
}) {
  const pages = Math.max(1, Math.ceil(total / limit));
  if (pages === 1 && page === 1) return null;
  return (
    <div className="flex items-center justify-between gap-2 border-t border-gray-200 p-3 text-xs text-gray-600">
      <button
        type="button"
        className={iconButton}
        aria-label="Previous page"
        disabled={page <= 1}
        onClick={() => onPage(page - 1)}
      >
        ‹
      </button>
      <span>
        Page {page} of {pages}
      </span>
      <button
        type="button"
        className={iconButton}
        aria-label="Next page"
        disabled={page >= pages}
        onClick={() => onPage(page + 1)}
      >
        ›
      </button>
    </div>
  );
}

const messageTypes = {
  image: { title: "Image", icon: Image },
  video: { title: "Video", icon: Video },
  audio: { title: "Audio", icon: AudioLines },
  document: { title: "Document", icon: FileText },
  sticker: { title: "Sticker", icon: Sticker },
  interactive: { title: "Interactive reply", icon: List },
  button: { title: "Button reply", icon: List },
};

export function MessageContent({
  message,
}: {
  message: Pick<Message, "content" | "media" | "messageType">;
}) {
  const type = messageTypes[message.messageType as keyof typeof messageTypes];
  const Icon = type?.icon ?? MessageSquare;
  const attachment =
    message.media !== null ||
    ["image", "video", "audio", "document", "sticker"].includes(
      message.messageType,
    );
  const title =
    type?.title ??
    (message.messageType === "text" ? "Text message" : "Unsupported message");
  return (
    <div className="min-w-0 space-y-2">
      {(attachment || message.messageType !== "text" || !message.content) && (
        <div className="flex items-center gap-2 rounded-md bg-[#f0f5f5] px-3 py-2 text-sm text-slate-700">
          <Icon
            size={17}
            className="shrink-0 text-[#005555]"
            aria-hidden="true"
          />
          <div className="min-w-0">
            <p className="font-medium">{title}</p>
            {attachment && (
              <p className="text-xs text-gray-600">Attachment unavailable</p>
            )}
            {!type && !attachment && message.messageType !== "text" && (
              <p className="break-all text-xs text-gray-600">
                {label(message.messageType)}
              </p>
            )}
          </div>
        </div>
      )}
      {message.content && (
        <p className="whitespace-pre-wrap text-sm leading-relaxed [overflow-wrap:anywhere]">
          {message.content}
        </p>
      )}
    </div>
  );
}

export function useInboxAction(onAccessError?: (error: unknown) => void) {
  const controller = useRef<AbortController | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>();
  const [notice, setNotice] = useState("");
  useLayoutEffect(() => () => controller.current?.abort(), []);

  async function run<T>(
    fn: (signal: AbortSignal) => Promise<T>,
    success: (value: T) => string | void,
  ) {
    if (controller.current && !controller.current.signal.aborted) return;
    const request = new AbortController();
    controller.current = request;
    setBusy(true);
    setError(undefined);
    setNotice("");
    try {
      const value = await fn(request.signal);
      if (!request.signal.aborted) setNotice(success(value) ?? "");
    } catch (error) {
      if (!request.signal.aborted) {
        setError(error);
        onAccessError?.(error);
      }
    } finally {
      if (!request.signal.aborted) {
        controller.current = null;
        setBusy(false);
      }
    }
  }

  function clearFeedback() {
    setError(undefined);
    setNotice("");
  }

  return { busy, error, notice, run, clearFeedback };
}
