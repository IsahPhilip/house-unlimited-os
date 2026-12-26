import type { Lead, Paginated } from "./crm";

export type SenderIdentity = "phone" | "bsuid" | "unresolved";
export type LeadSummary = {
  id: string;
  status: Lead["status"];
  source: Lead["source"];
  propertyInterest: string | null;
  assignedTo: { id: string; name: string | null } | null;
};

export type Conversation = {
  id: string;
  customerDisplayName: string | null;
  verifiedPhone: string | null;
  senderIdentityType: SenderIdentity | null;
  latestMessagePreview: string;
  latestMessageAt: string;
  unreadCount: number;
  needsReview?: boolean;
  leads: LeadSummary[];
};

export type ConversationDetails = Conversation & {
  senderUsername: string | null;
  contact: {
    id: string;
    name: string | null;
    verifiedPhone: string | null;
  } | null;
};

export type Message = {
  id: string;
  messageType: string;
  content: string | null;
  receivedAt: string;
  providerTimestamp: string;
  cursorProvider?: string;
  cursorReceived?: string;
  leadId: string | null;
  read: boolean;
  readAt: string | null;
  media: { type: string } | null;
  processingStatus?: "pending" | "processed" | "needs_review" | "dismissed";
  direction?: "inbound" | "outbound";
  deliveryStatus?: DeliveryStatus;
  origin?: "manual" | "automation";
  mode?: "mock" | "test";
};

export type DeliveryStatus =
  | "queued"
  | "sending"
  | "accepted"
  | "sent"
  | "delivered"
  | "read"
  | "failed"
  | "cancelled"
  | "unknown_delivery";
export type ReplyEligibility = {
  eligible: boolean;
  reason: string | null;
  mode: "mock" | "test";
  windowExpiresAt: string | null;
};
export type QueuedReply = {
  id: string;
  status: DeliveryStatus;
  mode: "mock" | "test";
};

export const deliveryLabels: Record<DeliveryStatus, string> = {
  queued: "Queued",
  sending: "Sending",
  accepted: "Accepted",
  sent: "Sent",
  delivered: "Delivered",
  read: "Read by recipient",
  failed: "Failed",
  cancelled: "Cancelled",
  unknown_delivery: "Delivery unknown",
};

export function canReplyToLead(
  permissions: readonly string[],
  staffId: string,
  lead?: LeadSummary,
) {
  return (
    !!lead &&
    (permissions.includes("leads:update:all") ||
      (permissions.includes("leads:update:assigned") &&
        lead.assignedTo?.id === staffId))
  );
}

export type MessagePage = {
  items: Message[];
  nextCursor: string | null;
  syncCursor?: string | null;
};
export type KnownMessage = Pick<
  Message,
  "id" | "leadId" | "readAt" | "processingStatus"
>;
export type MessageSync = {
  items: Message[];
  cursor: string | null;
  hasMore: boolean;
  known: KnownMessage[];
};
export type ConversationPage = Paginated<Conversation>;
export type UnreadCounts = {
  unreadMessages: number;
  unreadConversations: number;
  assignedUnreadMessages: number;
  assignedToMeUnreadMessages: number;
  unassignedUnreadMessages?: number;
  reviewUnreadMessages?: number;
};
export type ReadResult = {
  conversationId: string;
  unreadCount: number;
  totals: UnreadCounts;
};
export type InboxNote = {
  id: string;
  conversationId: string;
  leadId: string;
  content: string;
  createdAt: string;
  author: { id: string; name: string | null } | null;
};
export type ReviewItem = {
  id: string;
  conversationId: string | null;
  senderIdentityType: SenderIdentity;
  senderName: string | null;
  verifiedPhone: string | null;
  messageType: string;
  content: string | null;
  media: Message["media"];
  reviewReason: string | null;
  receivedAt: string;
  potentialLeads: LeadSummary[];
};
export type ReviewResolution =
  | { action: "link"; leadId: string; note: string }
  | {
      action: "create_lead";
      lead: { propertyInterest?: string };
      note: string;
    };
export type ReviewResult = {
  message: {
    id: string;
    conversationId: string;
    leadId: string;
    processingStatus: "processed";
    reviewedAt: string;
    reviewedBy: string;
    originalReviewReason: string | null;
  };
  lead: Pick<Lead, "id" | "status" | "propertyInterest" | "assignedTo">;
};

export type InboxFilters = {
  q: string;
  page: number;
  view: "all" | "unread" | "mine" | "unassigned" | "review";
  status: Lead["status"] | "";
  employee: string;
};

export const conversationsPath = "/whatsapp/conversations";

export function unreadLabel(count: number) {
  return `${count} unread ${count === 1 ? "message" : "messages"}`;
}

export function conversationListPath(filters: InboxFilters) {
  const query = new URLSearchParams({ page: String(filters.page) });
  if (filters.q) query.set("q", filters.q);
  if (filters.status) query.set("leadStatus", filters.status);
  if (filters.view === "unread") query.set("unreadOnly", "true");
  if (filters.view === "review") query.set("needsReview", "true");
  if (filters.view === "mine") query.set("assignedToMe", "true");
  else if (filters.view === "unassigned") query.set("unassigned", "true");
  else if (filters.employee) query.set("assignedTo", filters.employee);
  return `${conversationsPath}?${query}`;
}

export function historyPath(id: string, cursor?: string) {
  return `${conversationsPath}/${id}/messages${cursor ? `?${new URLSearchParams({ cursor })}` : ""}`;
}

export function messageSyncPath(
  id: string,
  cursor: string | null,
  known: string[],
  validateOnly = false,
) {
  const query = new URLSearchParams({ limit: "100" });
  if (cursor) query.set("cursor", cursor);
  if (known.length) query.set("known", known.join(","));
  if (validateOnly) query.set("validateOnly", "true");
  return `${conversationsPath}/${id}/messages/sync?${query}`;
}

export function mergeMessages(current: Message[], incoming: Message[]) {
  const messages = new Map(current.map((message) => [message.id, message]));
  for (const message of incoming) messages.set(message.id, message);
  return [...messages.values()].sort(
    (a, b) =>
      (a.cursorProvider ?? a.providerTimestamp).localeCompare(
        b.cursorProvider ?? b.providerTimestamp,
      ) ||
      (a.cursorReceived ?? a.receivedAt).localeCompare(
        b.cursorReceived ?? b.receivedAt,
      ) ||
      a.id.localeCompare(b.id),
  );
}

export function messageReadIds(
  selected: ReadonlySet<string>,
  messages: readonly Message[],
) {
  return messages
    .filter(
      ({ id, read, direction }) =>
        direction !== "outbound" && !read && selected.has(id),
    )
    .slice(0, 100)
    .map(({ id }) => id);
}

export const reviewReasons: Record<string, string> = {
  unsupported_or_empty_message: "Unsupported or empty message",
  unverified_phone_number: "Phone number unavailable",
  unresolved_sender_identity: "Sender identity unresolved",
  ambiguous_active_lead: "Multiple possible leads",
  previous_lead_requires_review: "Previous lead needs review",
  processing_failed: "Processing failed",
  whatsapp_preference_review: "Communication preference needs review",
  whatsapp_customer_opt_out: "Customer opted out",
};
