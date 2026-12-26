"use client";

import { useState } from "react";
import type { ReactNode } from "react";
import { Check, LoaderCircle } from "lucide-react";
import {
  ErrorMessage,
  primaryButton,
  secondaryButton,
} from "@/components/crm/crm-ui";
import { inboxError, useCrmQuery } from "@/components/whatsapp/inbox-data";

export function useAccountResource<T>(path: string) {
  const [revision, setRevision] = useState(0);
  return {
    query: useCrmQuery<T>(path, revision, { interval: 5_000, once: true }),
    refresh: () => setRevision((value) => value + 1),
  };
}

export function AccountCard({
  title,
  description,
  icon,
  children,
}: {
  title: string;
  description?: string;
  icon?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="account-card min-w-0">
      <header className="account-card-heading flex items-start gap-3 px-5 py-5 sm:px-6">
        {icon && <span className="account-icon">{icon}</span>}
        <div className="min-w-0">
          <h2 className="text-base font-semibold tracking-tight">{title}</h2>
          {description && (
            <p className="account-muted mt-1 text-sm">{description}</p>
          )}
        </div>
      </header>
      <div className="px-5 py-5 sm:px-6">{children}</div>
    </section>
  );
}

export function AccountValue({
  label,
  children,
}: {
  label: string;
  children?: ReactNode;
}) {
  return (
    <div className="min-w-0">
      <dt className="account-muted text-xs font-medium">{label}</dt>
      <dd className="mt-1.5 text-sm font-semibold [overflow-wrap:anywhere]">
        {children ?? "—"}
      </dd>
    </div>
  );
}

export function AccountFeedback({
  error,
  notice,
}: {
  error?: unknown;
  notice?: string;
}) {
  return (
    <>
      {!!error && (
        <ErrorMessage
          message={typeof error === "string" ? error : inboxError(error)}
        />
      )}
      {notice && (
        <p
          role="status"
          className="account-accent flex items-center gap-2 text-sm font-medium"
        >
          <Check size={16} aria-hidden="true" /> {notice}
        </p>
      )}
    </>
  );
}

export function AccountLoading({ title }: { title: string }) {
  return (
    <div
      role="status"
      className="account-card account-muted flex items-center gap-3 p-6 text-sm"
    >
      <LoaderCircle size={18} className="animate-spin" aria-hidden="true" />{" "}
      {title}
    </div>
  );
}

export function AccountLoadError({
  error,
  retry,
}: {
  error: unknown;
  retry: () => void;
}) {
  return (
    <div className="account-card space-y-3 p-5">
      <AccountFeedback error={error} />
      <button className={secondaryButton} onClick={retry} type="button">
        Try again
      </button>
    </div>
  );
}

export function AccountFormActions({
  busy,
  disabled,
  onCancel,
  label = "Save changes",
}: {
  busy: boolean;
  disabled?: boolean;
  onCancel: () => void;
  label?: string;
}) {
  return (
    <div className="account-form-footer flex flex-wrap justify-end gap-2 pt-4">
      <button
        className={secondaryButton}
        type="button"
        onClick={onCancel}
        disabled={busy || disabled}
      >
        Cancel
      </button>
      <button
        className={primaryButton}
        type="submit"
        disabled={busy || disabled}
      >
        {busy ? (
          <>
            <LoaderCircle
              size={16}
              aria-hidden="true"
              className="animate-spin"
            />{" "}
            Saving…
          </>
        ) : (
          label
        )}
      </button>
    </div>
  );
}
