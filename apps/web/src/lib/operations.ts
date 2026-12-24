import { crmRequest } from "./crm";

export type Payment = {
  id: string;
  reference: string;
  payer: string;
  amountNgn: string;
  method: string;
  paidOn: string;
  notes: string | null;
  status: "pending" | "verified" | "rejected";
  reviewedAt: string | null;
  reviewNote: string | null;
};

export type Project = {
  id: string;
  name: string;
  location: string;
  status: string;
  supervisorId: string | null;
};

export type ProjectRow = {
  project: Project;
  supervisorName: string | null;
  progress: number | null;
};

export type Supervisor = { id: string; name: string };

export type SiteReportRow = {
  report: {
    id: string;
    reportOn: string;
    percentComplete: number;
    notes: string;
  };
  authorName: string | null;
};

export type Employee = {
  id: string;
  employeeCode: string;
  fullName: string;
  workEmail: string | null;
  department: string;
  jobTitle: string;
  hiredOn: string;
  status: string;
};

export type StaffAccount = {
  id: string;
  name: string;
  email: string;
  roles: string[];
  suspended: boolean;
};

type StatusCount = { status: string; total: number };

export type Reports = {
  from: string;
  to: string;
  crm: (StatusCount & { source: string })[] | null;
  finance: (StatusCount & { amountNgn: string | null })[] | null;
  construction: { byStatus: StatusCount[]; siteReports: number } | null;
  workforce: { byStatus: StatusCount[]; hired: number } | null;
};

export function operationsRequest<T>(path: string, options?: RequestInit) {
  return crmRequest<T>(`/operations${path}`, options);
}

export function saveOperation<T>(
  path: string,
  body: object,
  method: "POST" | "PATCH" = "POST",
) {
  return operationsRequest<T>(path, { method, body: JSON.stringify(body) });
}

export function operationsQuery(
  path: string,
  page: number,
  q = "",
  status = "",
) {
  const params = new URLSearchParams({ page: String(page), limit: "15" });
  if (q) params.set("q", q);
  if (status) params.set("status", status);
  return `${path}?${params}`;
}

export function formText(form: FormData, field: string) {
  return String(form.get(field) ?? "").trim();
}

export function watDate(value = new Date()) {
  return new Date(value.getTime() + 3_600_000).toISOString().slice(0, 10);
}

export function displayDay(day: string) {
  return new Intl.DateTimeFormat("en-NG", {
    dateStyle: "medium",
    timeZone: "UTC",
  }).format(new Date(`${day}T00:00:00Z`));
}

export function formatNaira(amount: string | null) {
  const [whole, fraction = ""] = (amount ?? "0").split(".");
  return `₦${BigInt(whole).toLocaleString("en-NG")}.${fraction.padEnd(2, "0")}`;
}
