"use client";

import { useEffect, useRef, useState } from "react";
import type { FormEvent, ReactNode } from "react";

import {
  ErrorMessage,
  inputClass,
  secondaryButton,
} from "@/components/crm/crm-ui";
import { formText, operationsRequest } from "@/lib/operations";

export function useOperationsQuery<T>(path: string | null, revision = 0) {
  const [result, setResult] = useState<{
    key: string;
    data?: T;
    error?: string;
  }>();
  const key = `${path}:${revision}`;

  useEffect(() => {
    if (!path) return;
    const controller = new AbortController();
    operationsRequest<T>(path, { signal: controller.signal })
      .then((data) => {
        if (!controller.signal.aborted) setResult({ key, data });
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted)
          setResult({ key, error: errorMessage(error) });
      });
    return () => controller.abort();
  }, [path, key]);

  return result?.key === key ? result : undefined;
}

function errorMessage(error: unknown) {
  return error instanceof Error
    ? error.message
    : "The request could not be completed.";
}

export function useOperation() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  async function run(
    save: () => Promise<unknown>,
    message: string,
    onSuccess: () => void,
  ) {
    if (busy) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await save();
      setNotice(message);
      onSuccess();
    } catch (error) {
      setError(errorMessage(error));
    } finally {
      setBusy(false);
    }
  }

  return { busy, error, notice, run };
}

export function ModuleHeading({
  title,
  children,
}: {
  title: string;
  children?: ReactNode;
}) {
  return (
    <header className="flex flex-wrap items-center justify-between gap-3">
      <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">{title}</h1>
      {children}
    </header>
  );
}

export function Panel({
  title,
  children,
  focusKey,
}: {
  title: string;
  children: ReactNode;
  focusKey?: string;
}) {
  const panel = useRef<HTMLElement>(null);
  useEffect(() => {
    if (focusKey) panel.current?.focus();
  }, [focusKey]);

  return (
    <section
      ref={panel}
      tabIndex={focusKey ? -1 : undefined}
      aria-label={focusKey ? title : undefined}
      className="space-y-4 rounded-xl border border-gray-200 bg-white p-5"
    >
      <h2 className="text-lg font-semibold">{title}</h2>
      {children}
    </section>
  );
}

export function Feedback({
  error,
  notice,
}: {
  error?: string;
  notice?: string;
}) {
  return (
    <>
      {error && <ErrorMessage message={error} />}
      {notice && (
        <p
          role="status"
          className="rounded-lg bg-emerald-50 px-4 py-3 text-sm text-emerald-800"
        >
          {notice}
        </p>
      )}
    </>
  );
}

export function QueryState({
  error,
  loading,
  empty,
  retry,
}: {
  error?: string;
  loading?: boolean;
  empty?: string;
  retry?: () => void;
}) {
  if (error) {
    return (
      <div className="space-y-3">
        <ErrorMessage message={error} />
        {retry && (
          <button type="button" className={secondaryButton} onClick={retry}>
            Try again
          </button>
        )}
      </div>
    );
  }
  const message = loading ? "Loading…" : empty;
  return message ? (
    <p
      role="status"
      className="rounded-lg border border-dashed border-gray-200 px-4 py-6 text-sm text-gray-600"
    >
      {message}
    </p>
  ) : null;
}

export function FilterBar({
  placeholder,
  onSearch,
  children,
}: {
  placeholder: string;
  onSearch: (search: string, status: string) => void;
  children?: ReactNode;
}) {
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    onSearch(formText(form, "q"), formText(form, "status"));
  }
  return (
    <form onSubmit={submit} className="flex flex-wrap items-end gap-3">
      <label className="min-w-48 grow space-y-2 text-sm font-medium">
        <span className="block">Search</span>
        <input
          className={inputClass}
          name="q"
          type="search"
          maxLength={100}
          placeholder={placeholder}
        />
      </label>
      {children}
      <button className={secondaryButton}>Apply filters</button>
    </form>
  );
}

export const formGrid = "grid gap-4 sm:grid-cols-2";
export const tableCell = "px-4 py-3 align-top text-sm";

export function DataTable({
  columns,
  children,
}: {
  columns: string[];
  children: ReactNode;
}) {
  return (
    <div className="overflow-x-auto rounded-lg border border-gray-200">
      <table className="w-full text-left">
        <thead className="bg-slate-50 text-xs font-semibold text-slate-600">
          <tr>
            {columns.map((column) => (
              <th
                key={column}
                scope="col"
                className="whitespace-nowrap px-4 py-3"
              >
                {column}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-gray-100">{children}</tbody>
      </table>
    </div>
  );
}

export function Pager({
  page,
  total,
  limit,
  onPage,
}: {
  page: number;
  total: number;
  limit: number;
  onPage: (value: number) => void;
}) {
  if (page === 1 && total <= limit) return null;
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
      <button
        type="button"
        className={secondaryButton}
        disabled={page === 1}
        onClick={() => onPage(page - 1)}
      >
        Previous
      </button>
      <span>
        Page {page} of {Math.max(1, Math.ceil(total / limit))}
      </span>
      <button
        type="button"
        className={secondaryButton}
        disabled={page * limit >= total}
        onClick={() => onPage(page + 1)}
      >
        Next
      </button>
    </div>
  );
}
