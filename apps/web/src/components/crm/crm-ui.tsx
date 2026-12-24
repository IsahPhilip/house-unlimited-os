import type {
  InputHTMLAttributes,
  ReactNode,
} from "react";

import { label } from "@/lib/crm";

export const inputClass =
  "w-full rounded-lg border border-gray-200 bg-white px-3.5 py-2.5 text-sm text-[#172E2D] outline-none focus:border-[#005555] focus:ring-2 focus:ring-[#005555]/10 disabled:bg-gray-100";

export const primaryButton =
  "inline-flex items-center justify-center gap-2 rounded-lg bg-[#005555] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#004444] disabled:cursor-not-allowed disabled:opacity-50";

export const secondaryButton =
  "inline-flex items-center justify-center gap-2 rounded-lg border border-gray-200 bg-white px-4 py-2.5 text-sm font-medium text-[#172E2D] hover:bg-gray-50 disabled:opacity-50";

export function Field({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    <label className="block space-y-2">
      <span className="block text-sm font-medium text-gray-700">
        {title}
      </span>

      {children}
    </label>
  );
}

export function TextField({
  title,
  ...props
}: InputHTMLAttributes<HTMLInputElement> & {
  title: string;
}) {
  return (
    <Field title={title}>
      <input
        {...props}
        className={inputClass}
      />
    </Field>
  );
}

export function SelectField({
  title,
  name,
  options,
  defaultValue,
  placeholder,
}: {
  title: string;
  name: string;
  options: readonly string[];
  defaultValue?: string;
  placeholder?: string;
}) {
  return (
    <Field title={title}>
      <select
        name={name}
        defaultValue={defaultValue ?? ""}
        className={inputClass}
      >
        {placeholder && (
          <option value="">
            {placeholder}
          </option>
        )}

        {options.map((value) => (
          <option
            key={value}
            value={value}
          >
            {label(value)}
          </option>
        ))}
      </select>
    </Field>
  );
}

export function StatusBadge({
  status,
}: {
  status: string;
}) {
  const colors: Record<string, string> = {
    active: "bg-emerald-50 text-emerald-700",
    completed: "bg-emerald-50 text-emerald-700",
    in_progress: "bg-blue-50 text-blue-700",
    on_hold: "bg-amber-50 text-amber-700",
    on_leave: "bg-amber-50 text-amber-700",
    pending: "bg-amber-50 text-amber-700",
    rejected: "bg-red-50 text-red-700",
    suspended: "bg-red-50 text-red-700",
    verified: "bg-emerald-50 text-emerald-700",
    new: "bg-blue-50 text-blue-700",
    contacted:
      "bg-amber-50 text-amber-700",
    qualified:
      "bg-emerald-50 text-emerald-700",
    nurturing:
      "bg-purple-50 text-purple-700",
    unqualified:
      "bg-gray-100 text-gray-600",
    converted:
      "bg-[#005555]/10 text-[#005555]",
    lost:
      "bg-red-50 text-red-700",
  };

  return (
    <span
      className={`inline-flex whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-medium ${
        colors[status] ??
        "bg-gray-100 text-gray-600"
      }`}
    >
      {label(status)}
    </span>
  );
}

export function ErrorMessage({
  message,
}: {
  message: string;
}) {
  if (!message) {
    return null;
  }

  return (
    <div
      role="alert"
      className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700"
    >
      {message}
    </div>
  );
}
