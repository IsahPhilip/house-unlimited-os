"use client";

import { useWorkspacePreferences } from "@/components/account/workspace-preferences";

import { useState } from "react";
import type { FormEvent } from "react";

import {
  SelectField,
  StatusBadge,
  TextField,
  primaryButton,
  secondaryButton,
} from "@/components/crm/crm-ui";
import type { Paginated } from "@/lib/crm";
import {

  formText,
  operationsQuery,
  saveOperation,
  watDate,
  type Employee,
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

const statuses = ["active", "on_leave", "inactive"];

export default function EmployeesPage() {
  const { format: { dateOnly: displayDay } } = useWorkspacePreferences();
  const [page, setPage] = useState(1);
  const [filter, setFilter] = useState({ q: "", status: "" });
  const [revision, setRevision] = useState(0);
  const [editor, setEditor] = useState<"new" | Employee | null>(null);
  const operation = useOperation();
  const result = useOperationsQuery<Paginated<Employee>>(
    operationsQuery("/employees", page, filter.q, filter.status),
    revision,
  );
  const data = result?.data;
  const current = editor && editor !== "new" ? editor : undefined;
  const refresh = () => setRevision((value) => value + 1);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const body = {
      employeeCode: formText(form, "employeeCode"),
      fullName: formText(form, "fullName"),
      workEmail: formText(form, "workEmail") || null,
      department: formText(form, "department"),
      jobTitle: formText(form, "jobTitle"),
      hiredOn: formText(form, "hiredOn"),
      status: formText(form, "status"),
    };
    void operation.run(
      () =>
        current
          ? saveOperation(`/employees/${current.id}`, body, "PATCH")
          : saveOperation("/employees", body),
      current ? "Employee record updated." : "Employee added.",
      () => {
        setEditor(null);
        refresh();
      },
    );
  }

  return (
    <div className="space-y-6">
      <ModuleHeading title="Employees">
        <button
          className={primaryButton}
          disabled={operation.busy}
          onClick={() => setEditor("new")}
        >
          Add employee
        </button>
      </ModuleHeading>
      <Feedback {...operation} />
      {editor && (
        <Panel
          title={current ? "Edit employee" : "New employee"}
          focusKey={current?.id ?? "new"}
        >
          <form
            key={current?.id ?? "new"}
            onSubmit={submit}
            className="space-y-4"
          >
            <div className={formGrid}>
              <TextField
                title="Employee code"
                name="employeeCode"
                required
                maxLength={40}
                pattern="[a-zA-Z0-9_\-]+"
                defaultValue={current?.employeeCode}
              />
              <TextField
                title="Full name"
                name="fullName"
                required
                maxLength={160}
                defaultValue={current?.fullName}
              />
              <TextField
                title="Department"
                name="department"
                required
                maxLength={120}
                defaultValue={current?.department}
              />
              <TextField
                title="Job title"
                name="jobTitle"
                required
                maxLength={120}
                defaultValue={current?.jobTitle}
              />
              <TextField
                title="Work email"
                name="workEmail"
                type="email"
                maxLength={254}
                defaultValue={current?.workEmail ?? ""}
              />
              <TextField
                title="Hire date"
                name="hiredOn"
                type="date"
                required
                defaultValue={current?.hiredOn ?? watDate()}
              />
              <SelectField
                title="Status"
                name="status"
                options={statuses}
                defaultValue={current?.status ?? "active"}
              />
            </div>
            <div className="flex gap-3">
              <button className={primaryButton} disabled={operation.busy}>
                {operation.busy ? "Saving…" : "Save employee"}
              </button>
              <button
                type="button"
                className={secondaryButton}
                disabled={operation.busy}
                onClick={() => setEditor(null)}
              >
                Cancel
              </button>
            </div>
          </form>
        </Panel>
      )}
      <Panel title="Employee directory">
        <FilterBar
          placeholder="Name, code, department or job title"
          onSearch={(q, status) => {
            setPage(1);
            setFilter({ q, status });
          }}
        >
          <SelectField
            title="Status"
            name="status"
            options={statuses}
            placeholder="All statuses"
          />
        </FilterBar>
        <QueryState
          loading={!result}
          error={result?.error}
          empty={
            data?.items.length === 0
              ? "No employees match these filters."
              : undefined
          }
          retry={refresh}
        />
        {!!data?.items.length && (
          <DataTable
            columns={["Employee", "Role", "Hired", "Status", "Actions"]}
          >
            {data.items.map((employee) => (
              <tr key={employee.id}>
                <td className={tableCell}>
                  <p className="font-semibold">{employee.fullName}</p>
                  <p>
                    {employee.employeeCode}
                    {employee.workEmail ? ` · ${employee.workEmail}` : ""}
                  </p>
                </td>
                <td className={tableCell}>
                  <p>{employee.jobTitle}</p>
                  <p className="text-gray-600">{employee.department}</p>
                </td>
                <td className={`${tableCell} whitespace-nowrap`}>
                  {displayDay(employee.hiredOn)}
                </td>
                <td className={tableCell}>
                  <StatusBadge status={employee.status} />
                </td>
                <td className={tableCell}>
                  <button
                    className={secondaryButton}
                    disabled={operation.busy}
                    onClick={() => setEditor(employee)}
                  >
                    Edit
                  </button>
                </td>
              </tr>
            ))}
          </DataTable>
        )}
        {data && <Pager {...data} onPage={setPage} />}
      </Panel>
    </div>
  );
}
