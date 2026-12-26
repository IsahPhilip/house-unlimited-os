"use client";

import { useWorkspacePreferences } from "@/components/account/workspace-preferences";

import { useState } from "react";
import type { FormEvent } from "react";

import { TextField, primaryButton } from "@/components/crm/crm-ui";
import { label } from "@/lib/crm";
import {

  formatNaira,
  formText,
  type Reports,
} from "@/lib/operations";
import {
  DataTable,
  ModuleHeading,
  Panel,
  QueryState,
  tableCell,
  useOperationsQuery,
} from "./operations-ui";

function StatusTotals({ rows }: { rows: { status: string; total: number }[] }) {
  if (!rows.length)
    return <p className="text-sm text-gray-600">No records yet.</p>;
  return (
    <DataTable columns={["Status", "Count"]}>
      {rows.map((row) => (
        <tr key={row.status}>
          <td className={tableCell}>{label(row.status)}</td>
          <td className={tableCell}>{row.total}</td>
        </tr>
      ))}
    </DataTable>
  );
}

export default function ReportsPage({
  initialFrom,
  initialTo,
}: {
  initialFrom: string;
  initialTo: string;
}) {
  const { format: { dateOnly: displayDay } } = useWorkspacePreferences();
  const [range, setRange] = useState({ from: initialFrom, to: initialTo });
  const [from, setFrom] = useState(initialFrom);
  const [revision, setRevision] = useState(0);
  const result = useOperationsQuery<Reports>(
    `/reports?${new URLSearchParams(range)}`,
    revision,
  );
  const data = result?.data;
  const refresh = () => setRevision((value) => value + 1);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setRange({ from: formText(form, "from"), to: formText(form, "to") });
    refresh();
  }

  return (
    <div className="space-y-6">
      <ModuleHeading title="Reports" />
      <Panel title="Reporting period (WAT)">
        <form className="flex flex-wrap items-end gap-3" onSubmit={submit}>
          <TextField
            title="From"
            name="from"
            type="date"
            required
            value={from}
            onChange={(event) => setFrom(event.target.value)}
          />
          <TextField
            title="To"
            name="to"
            type="date"
            required
            min={from}
            defaultValue={initialTo}
          />
          <button className={primaryButton}>Run report</button>
        </form>
        {data && (
          <p className="text-sm text-gray-600">
            {displayDay(data.from)} – {displayDay(data.to)}
          </p>
        )}
      </Panel>
      <QueryState loading={!result} error={result?.error} retry={refresh} />
      {data &&
        !data.crm &&
        !data.finance &&
        !data.construction &&
        !data.workforce && (
          <QueryState empty="Your account has no module data available for reports." />
        )}
      {data?.crm && (
        <Panel title="CRM leads by source and status">
          <p className="text-sm text-gray-600">
            {data.crm.reduce((total, row) => total + row.total, 0)} leads
            created in this period
          </p>
          {data.crm.length ? (
            <DataTable columns={["Source", "Current status", "Leads"]}>
              {data.crm.map((row) => (
                <tr key={`${row.source}:${row.status}`}>
                  <td className={tableCell}>{label(row.source)}</td>
                  <td className={tableCell}>{label(row.status)}</td>
                  <td className={tableCell}>{row.total}</td>
                </tr>
              ))}
            </DataTable>
          ) : (
            <QueryState empty="No leads were created in this period." />
          )}
        </Panel>
      )}
      {data?.finance && (
        <Panel title="Payments by verification status">
          {data.finance.length ? (
            <DataTable columns={["Status", "Payments", "Amount (NGN)"]}>
              {data.finance.map((row) => (
                <tr key={row.status}>
                  <td className={tableCell}>{label(row.status)}</td>
                  <td className={tableCell}>{row.total}</td>
                  <td className={tableCell}>{formatNaira(row.amountNgn)}</td>
                </tr>
              ))}
            </DataTable>
          ) : (
            <QueryState empty="No payments fall in this period." />
          )}
        </Panel>
      )}
      <div className="grid gap-4 lg:grid-cols-2">
        {data?.construction && (
          <Panel title="Construction">
            <p className="text-sm text-gray-600">
              {data.construction.siteReports} site reports dated in this period
            </p>
            <h3 className="text-sm font-semibold">Current project statuses</h3>
            <StatusTotals rows={data.construction.byStatus} />
          </Panel>
        )}
        {data?.workforce && (
          <Panel title="Employees">
            <p className="text-sm text-gray-600">
              {data.workforce.hired} employees hired in this period
            </p>
            <h3 className="text-sm font-semibold">
              Current employment statuses
            </h3>
            <StatusTotals rows={data.workforce.byStatus} />
          </Panel>
        )}
      </div>
    </div>
  );
}
