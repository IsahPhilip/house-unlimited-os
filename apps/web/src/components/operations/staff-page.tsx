"use client";

import { useState } from "react";
import type { FormEvent } from "react";

import {
  StatusBadge,
  TextField,
  primaryButton,
  secondaryButton,
} from "@/components/crm/crm-ui";
import type { Paginated } from "@/lib/crm";
import { formatRole } from "@/lib/navigation";
import {
  formText,
  operationsQuery,
  saveOperation,
  type StaffAccount,
} from "@/lib/operations";
import {
  DataTable,
  Feedback,
  FilterBar,
  formGrid,
  ModuleHeading,
  Pager,
  Panel,
  QueryState,
  tableCell,
  useOperation,
  useOperationsQuery,
} from "./operations-ui";

type StaffPageData = Paginated<StaffAccount> & { roles: string[] };

export default function StaffPage({ ownId }: { ownId: string }) {
  const [page, setPage] = useState(1);
  const [q, setQ] = useState("");
  const [revision, setRevision] = useState(0);
  const [editor, setEditor] = useState<StaffAccount | "new" | null>(null);
  const [roleError, setRoleError] = useState("");
  const operation = useOperation();
  const result = useOperationsQuery<StaffPageData>(
    operationsQuery("/staff", page, q),
    revision,
  );
  const data = result?.data;
  const current = editor && editor !== "new" ? editor : undefined;
  const refresh = () => setRevision((value) => value + 1);

  function edit(account: StaffAccount | "new" | null) {
    setRoleError("");
    setEditor(account);
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const roles = form.getAll("roles").map(String);
    if (!roles.length) {
      setRoleError("Choose at least one role.");
      return;
    }
    setRoleError("");
    void operation.run(
      () =>
        current
          ? saveOperation(
              `/staff/${encodeURIComponent(current.id)}`,
              { action: "roles", roles },
              "PATCH",
            )
          : saveOperation("/staff", {
              name: formText(form, "name"),
              email: formText(form, "email"),
              password: String(form.get("password") ?? ""),
              roles,
            }),
      current ? "Staff roles updated." : "Staff account created.",
      () => {
        edit(null);
        refresh();
      },
    );
  }

  function changeAccess(account: StaffAccount) {
    const action = account.suspended ? "restore" : "suspend";
    if (
      !account.suspended &&
      !window.confirm(`Suspend access for ${account.name}?`)
    )
      return;
    void operation.run(
      () =>
        saveOperation(
          `/staff/${encodeURIComponent(account.id)}`,
          { action },
          "PATCH",
        ),
      account.suspended ? "Staff access restored." : "Staff access suspended.",
      () => {
        edit(null);
        refresh();
      },
    );
  }

  return (
    <div className="space-y-6">
      <ModuleHeading title="Staff Access">
        <button
          className={primaryButton}
          disabled={operation.busy || !data}
          onClick={() => edit("new")}
        >
          Create account
        </button>
      </ModuleHeading>
      <Feedback
        error={roleError || operation.error}
        notice={operation.notice}
      />
      {editor && data && (
        <Panel
          title={
            current ? `Edit roles · ${current.name}` : "Create staff account"
          }
          focusKey={current?.id ?? "new"}
        >
          <form
            key={current?.id ?? "new"}
            onSubmit={submit}
            className="space-y-4"
          >
            {!current && (
              <div className={formGrid}>
                <TextField
                  title="Full name"
                  name="name"
                  required
                  maxLength={160}
                />
                <TextField
                  title="Email"
                  name="email"
                  type="email"
                  required
                  maxLength={254}
                />
                <TextField
                  title="Initial password (12 characters minimum)"
                  name="password"
                  type="password"
                  autoComplete="new-password"
                  required
                  minLength={12}
                  maxLength={128}
                />
              </div>
            )}
            <fieldset className="space-y-3">
              <legend className="text-sm font-semibold">Roles</legend>
              <div className="flex flex-wrap gap-2">
                {data.roles.map((role) => (
                  <label
                    key={role}
                    className="inline-flex items-center gap-2 rounded-lg border border-gray-200 px-3 py-2 text-sm"
                  >
                    <input
                      type="checkbox"
                      name="roles"
                      value={role}
                      className="accent-[#005555]"
                      defaultChecked={current?.roles.includes(role)}
                    />
                    {formatRole(role)}
                  </label>
                ))}
              </div>
            </fieldset>
            <div className="flex gap-3">
              <button className={primaryButton} disabled={operation.busy}>
                {operation.busy
                  ? "Saving…"
                  : current
                    ? "Save roles"
                    : "Create account"}
              </button>
              <button
                type="button"
                className={secondaryButton}
                disabled={operation.busy}
                onClick={() => edit(null)}
              >
                Cancel
              </button>
            </div>
          </form>
        </Panel>
      )}
      <Panel title="Staff accounts">
        <FilterBar
          placeholder="Name or email address"
          onSearch={(search) => {
            edit(null);
            setPage(1);
            setQ(search);
          }}
        />
        <QueryState
          loading={!result}
          error={result?.error}
          empty={
            data?.items.length === 0
              ? "No staff accounts match these filters."
              : undefined
          }
          retry={refresh}
        />
        {!!data?.items.length && (
          <DataTable columns={["Account", "Roles", "Access", "Actions"]}>
            {data.items.map((account) => (
              <tr key={account.id}>
                <td className={tableCell}>
                  <p className="font-semibold">{account.name}</p>
                  <p>{account.email}</p>
                </td>
                <td className={tableCell}>
                  {account.roles.map(formatRole).join(", ") || "Unassigned"}
                </td>
                <td className={tableCell}>
                  <StatusBadge
                    status={account.suspended ? "suspended" : "active"}
                  />
                </td>
                <td className={tableCell}>
                  {account.id === ownId ? (
                    <span className="text-gray-600">Your account</span>
                  ) : (
                    <div className="flex flex-wrap gap-2">
                      <button
                        className={secondaryButton}
                        disabled={operation.busy}
                        onClick={() => edit(account)}
                      >
                        Edit roles
                      </button>
                      <button
                        className={secondaryButton}
                        disabled={operation.busy}
                        onClick={() => changeAccess(account)}
                      >
                        {account.suspended ? "Restore" : "Suspend"}
                      </button>
                    </div>
                  )}
                </td>
              </tr>
            ))}
          </DataTable>
        )}
        {data && (
          <Pager
            {...data}
            onPage={(value) => {
              edit(null);
              setPage(value);
            }}
          />
        )}
      </Panel>
    </div>
  );
}
