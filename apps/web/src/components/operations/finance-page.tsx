"use client";

import { useWorkspacePreferences } from "@/components/account/workspace-preferences";

import { useState } from "react";
import type { FormEvent } from "react";

import {
  Field,
  SelectField,
  StatusBadge,
  TextField,
  inputClass,
  primaryButton,
  secondaryButton,
} from "@/components/crm/crm-ui";
import { label, type Paginated } from "@/lib/crm";
import {

  formatNaira,
  formText,
  operationsQuery,
  saveOperation,
  watDate,
  type Payment,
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

const statuses = ["pending", "verified", "rejected"];
const methods = ["bank_transfer", "cash", "card", "other"];

export default function FinancePage({
  canRecord,
  canReview,
}: {
  canRecord: boolean;
  canReview: boolean;
}) {
  const { format: { dateOnly: displayDay } } = useWorkspacePreferences();
  const [page, setPage] = useState(1);
  const [filter, setFilter] = useState({ q: "", status: "" });
  const [revision, setRevision] = useState(0);
  const [editor, setEditor] = useState<"new" | Payment | null>(null);
  const operation = useOperation();
  const result = useOperationsQuery<Paginated<Payment>>(
    operationsQuery("/payments", page, filter.q, filter.status),
    revision,
  );
  const data = result?.data;
  const refresh = () => setRevision((value) => value + 1);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const isNew = editor === "new";
    const body = isNew
      ? {
          reference: formText(form, "reference"),
          payer: formText(form, "payer"),
          amountNgn: formText(form, "amountNgn"),
          method: formText(form, "method"),
          paidOn: formText(form, "paidOn"),
          notes: formText(form, "notes") || null,
        }
      : {
          status: formText(form, "status"),
          reviewNote: formText(form, "reviewNote") || null,
        };

    if (!editor) return;
    void operation.run(
      () =>
        editor === "new"
          ? saveOperation("/payments", body)
          : saveOperation(`/payments/${editor.id}/review`, body, "PATCH"),
      isNew ? "Payment recorded." : "Payment review saved.",
      () => {
        setEditor(null);
        refresh();
      },
    );
  }

  return (
    <div className="space-y-6">
      <ModuleHeading title="Finance">
        {canRecord && (
          <button
            className={primaryButton}
            disabled={operation.busy}
            onClick={() => setEditor("new")}
          >
            Record payment
          </button>
        )}
      </ModuleHeading>
      <Feedback {...operation} />
      {editor && (
        <Panel
          title={
            editor === "new" ? "Record payment" : `Review ${editor.reference}`
          }
          focusKey={editor === "new" ? "new" : editor.id}
        >
          {editor !== "new" && (
            <p className="text-sm text-gray-600">
              {editor.payer} · {formatNaira(editor.amountNgn)} ·{" "}
              {displayDay(editor.paidOn)}
            </p>
          )}
          <form
            key={editor === "new" ? "new" : editor.id}
            onSubmit={submit}
            className="space-y-4"
          >
            {editor === "new" ? (
              <>
                <div className={formGrid}>
                  <TextField
                    title="Payment reference"
                    name="reference"
                    required
                    maxLength={80}
                  />
                  <TextField
                    title="Payer"
                    name="payer"
                    required
                    maxLength={160}
                  />
                  <TextField
                    title="Amount (NGN)"
                    name="amountNgn"
                    required
                    inputMode="decimal"
                    pattern="[0-9]{1,12}(\.[0-9]{1,2})?"
                  />
                  <SelectField
                    title="Payment method"
                    name="method"
                    options={methods}
                    defaultValue="bank_transfer"
                  />
                  <TextField
                    title="Payment date"
                    name="paidOn"
                    type="date"
                    defaultValue={watDate()}
                    required
                  />
                </div>
                <Field title="Notes">
                  <textarea
                    name="notes"
                    className={inputClass}
                    rows={3}
                    maxLength={2000}
                  />
                </Field>
              </>
            ) : (
              <>
                <SelectField
                  title="Decision"
                  name="status"
                  options={["verified", "rejected"]}
                  defaultValue="verified"
                />
                <Field title="Review note (required for rejection)">
                  <textarea
                    name="reviewNote"
                    className={inputClass}
                    rows={3}
                    maxLength={2000}
                  />
                </Field>
              </>
            )}
            <div className="flex gap-3">
              <button className={primaryButton} disabled={operation.busy}>
                {operation.busy
                  ? "Saving…"
                  : editor === "new"
                    ? "Save payment"
                    : "Save review"}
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
      <Panel title="Payments">
        <FilterBar
          placeholder="Reference or payer"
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
              ? "No payments match these filters."
              : undefined
          }
          retry={refresh}
        />
        {!!data?.items.length && (
          <DataTable
            columns={
              canReview
                ? ["Payment", "Amount", "Paid on", "Status", "Actions"]
                : ["Payment", "Amount", "Paid on", "Status"]
            }
          >
            {data.items.map((payment) => (
              <tr key={payment.id}>
                <td className={tableCell}>
                  <p className="font-semibold">{payment.reference}</p>
                  <p>
                    {payment.payer} · {label(payment.method)}
                  </p>
                  {payment.notes && (
                    <p className="mt-1 whitespace-pre-wrap break-words text-gray-600">
                      {payment.notes}
                    </p>
                  )}
                </td>
                <td
                  className={`${tableCell} whitespace-nowrap font-medium tabular-nums`}
                >
                  {formatNaira(payment.amountNgn)}
                </td>
                <td className={`${tableCell} whitespace-nowrap`}>
                  {displayDay(payment.paidOn)}
                </td>
                <td className={tableCell}>
                  <StatusBadge status={payment.status} />
                  {payment.reviewNote && (
                    <p className="mt-1 whitespace-pre-wrap break-words text-gray-600">
                      {payment.reviewNote}
                    </p>
                  )}
                </td>
                {canReview && (
                  <td className={tableCell}>
                    {payment.status === "pending" && (
                      <button
                        className={secondaryButton}
                        disabled={operation.busy}
                        onClick={() => setEditor(payment)}
                      >
                        Review
                      </button>
                    )}
                  </td>
                )}
              </tr>
            ))}
          </DataTable>
        )}
        {data && <Pager {...data} onPage={setPage} />}
      </Panel>
    </div>
  );
}
