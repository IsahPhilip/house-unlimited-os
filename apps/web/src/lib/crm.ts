export const STATUSES = [
  "new",
  "contacted",
  "qualified",
  "nurturing",
  "unqualified",
  "converted",
  "lost",
] as const;

export const SOURCES = [
  "meta_ads",
  "google_ads",
  "instagram",
  "facebook",
  "linkedin",
  "youtube",
  "website",
  "referral",
  "walk_in",
  "organic_whatsapp",
  "other",
  "unknown",
] as const;

export const CHANNELS = [
  "whatsapp",
  "phone",
  "email",
  "website",
  "social_media",
  "in_person",
  "other",
] as const;

export const PROPERTY_TYPES = [
  "land",
  "apartment",
  "house",
  "commercial",
  "other",
] as const;

export const PRIORITIES = [
  "low",
  "normal",
  "high",
] as const;

export const ACTIVITY_TYPES = [
  "note",
  "phone_call",
  "whatsapp_message",
  "email",
  "meeting",
  "site_inspection",
  "follow_up",
] as const;

export type CrmDashboardData = {
  asOf: string;

  scope: "all" | "assigned";

  summary: {
    total: number;
    active: number;
    assigned: number;
    unassigned: number;
    receivedToday: number;
    overdue: number;
    dueToday: number;
  };

  byStatus: Record<
    (typeof STATUSES)[number],
    number
  >;

  followUps: {
    id: string;
    contactName: string | null;
    propertyInterest: string | null;
    status: string;
    priority: string;
    assigneeName: string | null;
    nextFollowUpAt: string | null;
    dueState: "overdue" | "today";
  }[];

  management: {
    sources: {
      source: string;
      total: number;
      qualified: number;
      converted: number;
    }[];

    staff: {
      staffId: string | null;
      name: string | null;
      total: number;
      active: number;
      overdue: number;
      converted: number;
    }[];
  } | null;
};

export type Contact = {
  id: string;
  fullName: string | null;
  phoneE164: string | null;
  email: string | null;
};

export type Lead = {
  id: string;
  contactId: string;

  status: (typeof STATUSES)[number];

  source: (typeof SOURCES)[number];

  channel: (typeof CHANNELS)[number];

  priority: (typeof PRIORITIES)[number];

  propertyType:
    | (typeof PROPERTY_TYPES)[number]
    | null;

  propertyInterest: string | null;
  preferredLocation: string | null;

  budgetMinNgn: string | null;
  budgetMaxNgn: string | null;

  campaignName: string | null;

  assignedTo: string | null;
  assignedAt: string | null;

  lastContactedAt: string | null;
  nextFollowUpAt: string | null;

  createdAt: string;
  updatedAt: string;
};

export type LeadRecord = {
  lead: Lead;
  contact: Contact;
  assigneeName: string | null;
};

export type LeadActivity = {
  id: string;
  leadId: string;
  type: string;
  description: string | null;
  details: Record<string, unknown>;
  createdAt: string;
};

export type ActivityRecord = {
  activity: LeadActivity;
  performedByName: string | null;
};

export type Assignee = {
  id: string;
  name: string;
  roles: string[];
};

export type Paginated<T> = {
  items: T[];
  total: number;
  page: number;
  limit: number;
  totalPages?: number;
};

export type LeadStats = {
  total: number;

  byStatus: Record<
    (typeof STATUSES)[number],
    number
  >;
};

export function label(value: string) {
  const special: Record<string, string> = {
    meta_ads: "Meta Ads",
    google_ads: "Google Ads",
    linkedin: "LinkedIn",
    youtube: "YouTube",
    whatsapp: "WhatsApp",
    organic_whatsapp: "Organic WhatsApp",
    whatsapp_message: "WhatsApp message",
  };

  return (
    special[value] ??
    value
      .split("_")
      .map(
        (word) =>
          word.charAt(0).toUpperCase() +
          word.slice(1),
      )
      .join(" ")
  );
}

export function formatMoney(
  value: string | null,
) {
  if (value === null) {
    return "—";
  }

  return new Intl.NumberFormat("en-NG", {
    style: "currency",
    currency: "NGN",
    maximumFractionDigits: 2,
  }).format(Number(value));
}

export function formatDate(
  value: string | null,
) {
  if (!value) {
    return "—";
  }

  return new Intl.DateTimeFormat(
    "en-NG",
    {
      dateStyle: "medium",
      timeStyle: "short",
      timeZone: "Africa/Lagos",
    },
  ).format(new Date(value));
}

export function toWatInput(
  value: string | null,
) {
  if (!value) {
    return "";
  }

  return new Date(
    new Date(value).getTime() +
      60 * 60 * 1000,
  )
    .toISOString()
    .slice(0, 16);
}

export const WORKSPACE_SESSION_ENDED = "workspace-session-ended";

export function workspaceSessionChannel() {
  try {
    return typeof window.BroadcastChannel === "function"
      ? new window.BroadcastChannel(WORKSPACE_SESSION_ENDED) : null;
  } catch {
    return null;
  }
}

export function notifyWorkspaceSessionChange() {
  window.dispatchEvent(new Event(WORKSPACE_SESSION_ENDED));
  const channel = workspaceSessionChannel();
  channel?.postMessage(WORKSPACE_SESSION_ENDED);
  channel?.close();
}

export class CrmRequestError extends Error {
  readonly status: number;
  readonly retryAfterMs?: number;
  constructor(
    status: number,
    message: string,
    retryAfterMs?: number,
  ) {
    super(message);
    this.status = status;
    this.retryAfterMs = retryAfterMs;
    this.name = "CrmRequestError";
  }
}

export async function crmRequest<T>(
  path: string,
  options: RequestInit = {},
): Promise<T> {
  const headers = new Headers(
    options.headers,
  );

  headers.set(
    "Accept",
    "application/json",
  );

  if (options.body && !headers.has("Content-Type")) {
    headers.set(
      "Content-Type",
      "application/json",
    );
  }

  const response = await fetch(
    `/api/crm${path}`,
    {
      ...options,
      headers,
      credentials: "same-origin",
      cache: "no-store",
    },
  );

  // An aborted request may belong to a workspace or route the user has left.
  options.signal?.throwIfAborted();
  if (response.status === 401) {
    notifyWorkspaceSessionChange();
    window.location.replace("/login");

    throw new CrmRequestError(
      401,
      "Your session has expired.",
    );
  }

  const data = await response
    .json()
    .catch(() => null);
  options.signal?.throwIfAborted();

  if (!response.ok) {
    const errorData = data as {
      message?: string;
      errors?: {
        field: string;
        message: string;
      }[];
    } | null;

    const validationMessage =
      errorData?.errors
        ?.map(
          (item) =>
            `${item.field}: ${item.message}`,
        )
        .join("; ");

    const retryAfter = response.headers.get("Retry-After");
    const retryAfterMs = retryAfter
      ? /^\d+$/.test(retryAfter)
        ? Number(retryAfter) * 1_000
        : Date.parse(retryAfter) - Date.now()
      : NaN;
    throw new CrmRequestError(
      response.status,
      validationMessage ||
        errorData?.message ||
        "The request could not be completed.",
      Number.isFinite(retryAfterMs) ? Math.max(0, retryAfterMs) : undefined,
    );
  }

  return data as T;
}
