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
import type { Paginated } from "@/lib/crm";
import {

  formText,
  operationsQuery,
  saveOperation,
  watDate,
  type Project,
  type ProjectRow,
  type SiteReportRow,
  type Supervisor,
} from "@/lib/operations";
import {
  Feedback,
  FilterBar,
  formGrid,
  ModuleHeading,
  Pager,
  Panel,
  QueryState,
  useOperation,
  useOperationsQuery,
} from "./operations-ui";

const statuses = ["planned", "in_progress", "on_hold", "completed"];

export default function ConstructionPage({
  canManage,
  canReport,
}: {
  canManage: boolean;
  canReport: boolean;
}) {
  const { format: { dateOnly: displayDay } } = useWorkspacePreferences();
  const [q, setQ] = useState("");
  const [page, setPage] = useState(1);
  const [historyPage, setHistoryPage] = useState(1);
  const [revision, setRevision] = useState(0);
  const [editor, setEditor] = useState<Project | "new" | null>(null);
  const [selected, setSelected] = useState<Project | null>(null);
  const [reporting, setReporting] = useState(false);
  const operation = useOperation();
  const result = useOperationsQuery<Paginated<ProjectRow>>(
    operationsQuery("/projects", page, q),
    revision,
  );
  const supervisors = useOperationsQuery<Supervisor[]>(
    canManage && editor ? "/project-supervisors" : null,
    revision,
  );
  const history = useOperationsQuery<Paginated<SiteReportRow>>(
    selected
      ? operationsQuery(`/projects/${selected.id}/site-reports`, historyPage)
      : null,
    revision,
  );
  const refresh = () => setRevision((value) => value + 1);
  const current = editor && editor !== "new" ? editor : undefined;

  function openProject(project: Project) {
    setSelected(project);
    setHistoryPage(1);
    setReporting(false);
  }

  function submitProject(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const body = {
      name: formText(form, "name"),
      location: formText(form, "location"),
      status: formText(form, "status"),
      supervisorId: formText(form, "supervisorId") || null,
    };
    void operation.run(
      () =>
        current
          ? saveOperation(`/projects/${current.id}`, body, "PATCH")
          : saveOperation("/projects", body),
      current ? "Project updated." : "Project created.",
      () => {
        if (current && selected?.id === current.id)
          setSelected({ id: current.id, ...body });
        setEditor(null);
        refresh();
      },
    );
  }

  function submitReport(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selected) return;
    const form = new FormData(event.currentTarget);
    const percentComplete = formText(form, "percentComplete");
    if (!percentComplete) return;
    void operation.run(
      () =>
        saveOperation(`/projects/${selected.id}/site-reports`, {
          reportOn: formText(form, "reportOn"),
          percentComplete: Number(percentComplete),
          notes: formText(form, "notes"),
        }),
      "Site report added.",
      () => {
        setReporting(false);
        setHistoryPage(1);
        refresh();
      },
    );
  }

  return (
    <div className="space-y-6">
      <ModuleHeading title="Construction">
        {canManage && (
          <button
            className={primaryButton}
            disabled={operation.busy}
            onClick={() => setEditor("new")}
          >
            New project
          </button>
        )}
      </ModuleHeading>
      <Feedback {...operation} />
      {editor && (
        <Panel
          title={current ? "Edit project" : "New project"}
          focusKey={current?.id ?? "new"}
        >
          <QueryState
            loading={!supervisors}
            error={supervisors?.error}
            retry={refresh}
          />
          {supervisors?.data && (
            <form
              key={current?.id ?? "new"}
              onSubmit={submitProject}
              className="space-y-4"
            >
              <div className={formGrid}>
                <TextField
                  title="Project name"
                  name="name"
                  required
                  maxLength={160}
                  defaultValue={current?.name}
                />
                <TextField
                  title="Location"
                  name="location"
                  required
                  maxLength={160}
                  defaultValue={current?.location}
                />
                <SelectField
                  title="Project status"
                  name="status"
                  options={statuses}
                  defaultValue={current?.status ?? "planned"}
                />
                <Field title="Site supervisor">
                  <select
                    className={inputClass}
                    name="supervisorId"
                    defaultValue={current?.supervisorId ?? ""}
                  >
                    <option value="">Unassigned</option>
                    {current?.supervisorId &&
                      !supervisors.data.some(
                        ({ id }) => id === current.supervisorId,
                      ) && (
                        <option value={current.supervisorId}>
                          Current supervisor (unavailable)
                        </option>
                      )}
                    {supervisors.data.map(({ id, name }) => (
                      <option key={id} value={id}>
                        {name}
                      </option>
                    ))}
                  </select>
                </Field>
              </div>
              <div className="flex gap-3">
                <button className={primaryButton} disabled={operation.busy}>
                  {operation.busy ? "Saving…" : "Save project"}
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
          )}
          {!supervisors?.data && (
            <button
              type="button"
              className={secondaryButton}
              onClick={() => setEditor(null)}
            >
              Cancel
            </button>
          )}
        </Panel>
      )}
      <Panel title={canManage ? "Projects" : "My projects"}>
        <FilterBar
          placeholder="Project or location"
          onSearch={(search) => {
            setQ(search);
            setPage(1);
          }}
        />
        <QueryState
          loading={!result}
          error={result?.error}
          empty={
            result?.data?.items.length === 0
              ? "No projects match these filters."
              : undefined
          }
          retry={refresh}
        />
        {!!result?.data?.items.length && (
          <div className="grid gap-3 md:grid-cols-2">
            {result.data.items.map(({ project, supervisorName, progress }) => (
              <article
                key={project.id}
                className="space-y-3 rounded-lg border border-gray-200 p-4"
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h3 className="font-semibold">{project.name}</h3>
                    <p className="text-sm text-gray-600">{project.location}</p>
                  </div>
                  <StatusBadge status={project.status} />
                </div>
                <p className="text-sm text-gray-600">
                  Supervisor {supervisorName ?? "unassigned"}
                </p>
                {progress === null ? (
                  <p className="text-sm text-gray-600">No progress reported.</p>
                ) : (
                  <label className="block space-y-1 text-sm">
                    <span>{progress}% complete</span>
                    <progress
                      value={progress}
                      max={100}
                      className="block h-2 w-full accent-[#005555]"
                    />
                  </label>
                )}
                <div className="flex flex-wrap gap-2">
                  <button
                    className={secondaryButton}
                    aria-pressed={selected?.id === project.id}
                    disabled={operation.busy}
                    onClick={() => openProject(project)}
                  >
                    Site reports
                  </button>
                  {canManage && (
                    <button
                      className={secondaryButton}
                      disabled={operation.busy}
                      onClick={() => setEditor(project)}
                    >
                      Edit project
                    </button>
                  )}
                </div>
              </article>
            ))}
          </div>
        )}
        {result?.data && <Pager {...result.data} onPage={setPage} />}
      </Panel>
      {selected && (
        <Panel title={`Site reports · ${selected.name}`} focusKey={selected.id}>
          <div className="flex flex-wrap gap-2">
            {canReport && (
              <button
                className={primaryButton}
                disabled={operation.busy}
                aria-expanded={reporting}
                onClick={() => setReporting(!reporting)}
              >
                {reporting ? "Hide report form" : "Add site report"}
              </button>
            )}
            <button
              className={secondaryButton}
              disabled={operation.busy}
              onClick={() => setSelected(null)}
            >
              Close reports
            </button>
          </div>
          {reporting && (
            <form
              key={selected.id}
              onSubmit={submitReport}
              className="space-y-4 rounded-lg bg-slate-50 p-4"
            >
              <div className={formGrid}>
                <TextField
                  title="Report date"
                  name="reportOn"
                  type="date"
                  required
                  defaultValue={watDate()}
                />
                <TextField
                  title="Percent complete"
                  name="percentComplete"
                  type="number"
                  min={0}
                  max={100}
                  step={1}
                  required
                />
              </div>
              <Field title="Progress notes">
                <textarea
                  name="notes"
                  className={inputClass}
                  rows={3}
                  required
                  maxLength={2000}
                />
              </Field>
              <button className={primaryButton} disabled={operation.busy}>
                {operation.busy ? "Saving…" : "Save site report"}
              </button>
            </form>
          )}
          <QueryState
            loading={!history}
            error={history?.error}
            empty={
              history?.data?.items.length === 0
                ? "There are no site reports for this project."
                : undefined
            }
            retry={refresh}
          />
          {history?.data?.items.map(({ report, authorName }) => (
            <article
              key={report.id}
              className="space-y-2 border-t border-gray-200 pt-3 text-sm"
            >
              <h3 className="font-semibold">
                {displayDay(report.reportOn)} · {report.percentComplete}%
                complete
              </h3>
              <p className="text-gray-600">
                {authorName ?? "Former staff member"}
              </p>
              <p className="whitespace-pre-wrap break-words">{report.notes}</p>
            </article>
          ))}
          {history?.data && <Pager {...history.data} onPage={setHistoryPage} />}
        </Panel>
      )}
    </div>
  );
}
