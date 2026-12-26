export const accountPath = "/staff/account";

export type AccountPreferences = {
  displayName: string | null;
  language: "en-NG" | "en-GB" | "en-US";
  timezone: string;
  dateFormat: "long" | "day-first" | "month-first" | "iso";
  timeFormat: "12h" | "24h";
  theme: "light" | "dark" | "system";
  inApp: boolean;
  newLeads: boolean;
  whatsapp: boolean;
  assignments: boolean;
  followUps: boolean;
  showWorkspaceAvatar: boolean;
  showSessionNetwork: boolean;
};

export const defaultAccountPreferences: AccountPreferences = {
  displayName: null,
  language: "en-NG",
  timezone: "Africa/Lagos",
  dateFormat: "long",
  timeFormat: "24h",
  theme: "system",
  inApp: true,
  newLeads: true,
  whatsapp: true,
  assignments: true,
  followUps: true,
  showWorkspaceAvatar: true,
  showSessionNetwork: false,
};

export type WorkspaceAccount = {
  preferences: AccountPreferences;
  fullName: string;
  avatarVersion: string | null;
  companyName: string;
};

export type StaffAccount = {
  fullName: string;
  email: string;
  emailVerified: boolean;
  phone: string | null;
  status: string;
  roles: string[];
  permissions: string[];
  createdAt: string;
  lastLoginAt: string | null;
  avatarVersion: string | null;
  employment: {
    employeeCode: string;
    fullName: string;
    workEmail: string | null;
    department: string;
    jobTitle: string;
    hiredOn: string;
    status: string;
  } | null;
  activity: { id: string; occurredAt: string; action: string }[];
};

export type StaffSession = {
  userAgent: string | null;
  network?: string | null;
  createdAt: string;
  expiresAt: string;
  current: boolean;
};

export type CompanySettings = {
  name: string;
  email: string | null;
  phone: string | null;
  address: string | null;
  website: string | null;
};
export type AdminSettings = {
  company: CompanySettings;
  integrations: {
    whatsappWebhook: boolean;
    whatsappLeadProcessing: boolean;
    whatsappOutbound: boolean;
    whatsappMode: "mock" | "test";
    whatsappAutomation: boolean;
  };
};

export function accountInitials(name: string) {
  return (
    name
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((word) => [...word][0] ?? "")
      .join("")
      .toUpperCase() || "U"
  );
}

export function avatarUrl(version: string) {
  return `/api/crm${accountPath}/avatar?v=${encodeURIComponent(version)}`;
}

export function workspaceFormatters(
  settings: Pick<
    AccountPreferences,
    "language" | "timezone" | "dateFormat" | "timeFormat"
  >,
) {
  const locale =
    settings.dateFormat === "day-first"
      ? "en-GB"
      : settings.dateFormat === "month-first"
        ? "en-US"
        : settings.language;
  const format: Intl.DateTimeFormatOptions =
    settings.dateFormat === "long"
      ? { day: "numeric", month: "long", year: "numeric" }
      : { day: "2-digit", month: "2-digit", year: "numeric" };
  const day = new Intl.DateTimeFormat(locale, {
    timeZone: settings.timezone,
    ...format,
  });
  const calendarDay = new Intl.DateTimeFormat(locale, {
    timeZone: "UTC",
    ...format,
  });
  const time = new Intl.DateTimeFormat(settings.language, {
    timeZone: settings.timezone,
    hour: "numeric",
    minute: "2-digit",
    hourCycle: settings.timeFormat === "12h" ? "h12" : "h23",
  });

  function dateOnly(value: string | null | undefined) {
    if (!value) return "—";
    const calendar = /^\d{4}-\d{2}-\d{2}$/.test(value);
    const date = new Date(calendar ? `${value}T00:00:00Z` : value);
    if (!Number.isFinite(date.getTime())) return "—";
    const formatter = calendar ? calendarDay : day;
    if (settings.dateFormat === "iso") {
      const parts = formatter.formatToParts(date);
      return ["year", "month", "day"]
        .map((type) => parts.find((part) => part.type === type)?.value)
        .join("-");
    }
    return formatter.format(date);
  }
  function timeOnly(value: string) {
    const date = new Date(value);
    return Number.isFinite(date.getTime()) ? time.format(date) : "—";
  }
  function dateTime(value: string | null | undefined) {
    if (!value || !value.includes("T") || !Number.isFinite(Date.parse(value)))
      return dateOnly(value);
    return `${dateOnly(value)}, ${timeOnly(value)}`;
  }
  return { dateOnly, timeOnly, dateTime };
}
