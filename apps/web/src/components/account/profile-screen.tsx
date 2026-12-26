"use client";

import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import {
  BriefcaseBusiness,
  Camera,
  ChevronRight,
  Clock3,
  Mail,
  Pencil,
  ShieldCheck,
  UserRound,
} from "lucide-react";
import Link from "next/link";
import Image from "next/image";
import {
  Field,
  inputClass,
  primaryButton,
  secondaryButton,
} from "@/components/crm/crm-ui";
import { useInboxAction } from "@/components/whatsapp/inbox-ui";
import { crmRequest, label } from "@/lib/crm";
import { accountPath } from "@/lib/account";
import type { StaffAccount } from "@/lib/account";
import { formatRole } from "@/lib/navigation";
import { AccountAvatar } from "./account-avatar";
import {
  AccountCard,
  AccountFeedback,
  AccountFormActions,
  AccountLoadError,
  AccountLoading,
  AccountValue,
  useAccountResource,
} from "./account-ui";
import { useWorkspacePreferences } from "./workspace-preferences";

const permissionGroups: Record<string, string> = {
  leads: "Lead management",
  whatsapp: "WhatsApp",
  finance: "Finance",
  construction: "Construction",
  hr: "Human resources",
  reports: "Reporting",
  staff: "Staff administration",
};
const actionLabels: Record<string, string> = {
  signed_in: "Signed in",
  profile_updated: "Profile details updated",
  photo_updated: "Profile photo updated",
  photo_removed: "Profile photo removed",
  general_updated: "General settings updated",
  notifications_updated: "Notification settings updated",
  appearance_updated: "Theme updated",
  privacy_updated: "Privacy settings updated",
};

function permissionLabel(permission: string) {
  const [, action, scope] = permission.split(":");
  if (action === "read")
    return scope === "all"
      ? "View all leads"
      : scope === "assigned"
        ? "View assigned leads"
        : "View reports";
  if (action === "update")
    return scope === "all" ? "Edit all leads" : "Edit assigned leads";
  const actions: Record<string, string> = {
    manage: "Manage records and settings",
    create: "Create leads",
    assign: "Assign leads",
    record: "Record payments",
    verify: "Verify payments",
    report: "Submit site reports",
    review: "Review incoming messages",
  };
  return actions[action] ?? label(action ?? permission);
}

export default function ProfileScreen() {
  const resource = useAccountResource<StaffAccount>(accountPath);
  const { account, setAccount, format } = useWorkspacePreferences();
  const [editing, setEditing] = useState(false);
  const [photoEditing, setPhotoEditing] = useState(false);
  const [notice, setNotice] = useState("");
  const profile = resource.query?.data;
  const details = useRef<HTMLDivElement>(null);

  function edit() {
    setNotice("");
    setEditing(true);
    requestAnimationFrame(() => {
      details.current?.scrollIntoView({ block: "nearest" });
      details.current?.querySelector<HTMLInputElement>("input")?.focus();
    });
  }

  return (
    <div className="account-page space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <h1 className="account-title">My profile</h1>
        <Link
          href="/settings"
          className="account-accent inline-flex items-center gap-1 text-sm font-semibold hover:underline"
        >
          Account settings <ChevronRight size={16} aria-hidden="true" />
        </Link>
      </header>
      {!profile &&
        (resource.query?.error ? (
          <AccountLoadError
            error={resource.query.error}
            retry={resource.refresh}
          />
        ) : (
          <AccountLoading
            title={
              resource.query?.status === "offline"
                ? "Offline · Waiting to load your profile"
                : "Loading your profile"
            }
          />
        ))}
      {profile && (
        <>
          <section className="account-hero overflow-hidden rounded-2xl">
            <div className="flex flex-wrap items-center gap-5 p-5 text-white sm:p-8">
              <AccountAvatar
                name={profile.fullName}
                version={profile.avatarVersion}
                size={84}
                className="border-2 border-white/35 text-2xl"
              />
              <div className="min-w-0 grow">
                <h2 className="text-2xl font-semibold tracking-tight [overflow-wrap:anywhere] sm:text-[2rem]">
                  {profile.fullName}
                </h2>
                {profile.employment && (
                  <p className="mt-1 text-sm text-white/85">
                    {profile.employment.jobTitle} ·{" "}
                    {profile.employment.department}
                  </p>
                )}
                <p className="mt-3 inline-flex items-center gap-2 rounded-full border border-white/30 px-2.5 py-1 text-xs font-semibold">
                  <span
                    className="size-1.5 rounded-full bg-[#a7e9ce]"
                    aria-hidden="true"
                  />{" "}
                  {label(profile.status)} account
                </p>
              </div>
              <div className="flex w-full flex-wrap gap-2 sm:w-auto">
                <button
                  type="button"
                  className="account-hero-button"
                  onClick={() => {
                    setNotice("");
                    setPhotoEditing(!photoEditing);
                  }}
                  aria-expanded={photoEditing}
                >
                  <Camera size={16} aria-hidden="true" /> Profile photo
                </button>
                <button
                  type="button"
                  className="account-hero-button account-hero-primary"
                  onClick={edit}
                >
                  <Pencil size={16} aria-hidden="true" /> Edit profile
                </button>
              </div>
            </div>
            <dl className="account-hero-strip grid gap-4 px-5 py-4 sm:grid-cols-3 sm:px-8">
              <AccountValue label="Assigned roles">
                {profile.roles.map(formatRole).join(", ")}
              </AccountValue>
              <AccountValue label="Account created">
                {format.dateOnly(profile.createdAt)}
              </AccountValue>
              <AccountValue label="Last sign-in">
                {profile.lastLoginAt
                  ? format.dateTime(profile.lastLoginAt)
                  : "Unavailable"}
              </AccountValue>
            </dl>
          </section>
          <AccountFeedback notice={notice} />
          {photoEditing && (
            <PhotoEditor
              profile={profile}
              onCancel={() => setPhotoEditing(false)}
              onSaved={(version, message) => {
                setAccount((current) => ({
                  ...current,
                  avatarVersion: version,
                }));
                resource.refresh();
                setPhotoEditing(false);
                setNotice(message);
              }}
            />
          )}
          <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1.22fr)_minmax(0,1fr)]">
            <div className="min-w-0 space-y-5" ref={details}>
              {editing ? (
                <ProfileForm
                  profile={profile}
                  onCancel={() => setEditing(false)}
                  onSaved={(updated) => {
                    setAccount((current) => ({
                      ...current,
                      fullName: updated.fullName,
                    }));
                    setEditing(false);
                    setNotice("Profile updated.");
                    resource.refresh();
                  }}
                />
              ) : (
                <>
                  <AccountCard
                    title="Personal information"
                    icon={<UserRound size={19} />}
                  >
                    <dl className="grid gap-5 sm:grid-cols-2">
                      <AccountValue label="Full name">
                        {profile.fullName}
                      </AccountValue>
                      <AccountValue label="Workspace display name">
                        {account.preferences.displayName ?? profile.fullName}
                      </AccountValue>
                    </dl>
                  </AccountCard>
                  <AccountCard
                    title="Contact information"
                    icon={<Mail size={19} />}
                  >
                    <dl className="grid gap-5 sm:grid-cols-2">
                      <AccountValue label="Sign-in email">
                        {profile.email}
                      </AccountValue>
                      <AccountValue label="Contact phone">
                        {profile.phone ?? "Not added"}
                      </AccountValue>
                      {profile.employment?.workEmail &&
                        profile.employment.workEmail !== profile.email && (
                          <AccountValue label="Work email">
                            {profile.employment.workEmail}
                          </AccountValue>
                        )}
                    </dl>
                  </AccountCard>
                </>
              )}
              <AccountCard
                title="Employment"
                icon={<BriefcaseBusiness size={19} />}
              >
                {profile.employment ? (
                  <dl className="grid gap-5 sm:grid-cols-2">
                    <AccountValue label="Employee ID">
                      {profile.employment.employeeCode}
                    </AccountValue>
                    <AccountValue label="Department">
                      {profile.employment.department}
                    </AccountValue>
                    <AccountValue label="Job title">
                      {profile.employment.jobTitle}
                    </AccountValue>
                    <AccountValue label="Start date">
                      {format.dateOnly(profile.employment.hiredOn)}
                    </AccountValue>
                    <AccountValue label="Employment status">
                      {label(profile.employment.status)}
                    </AccountValue>
                    <AccountValue label="Assigned roles">
                      {profile.roles.map(formatRole).join(", ")}
                    </AccountValue>
                  </dl>
                ) : (
                  <>
                    <dl>
                      <AccountValue label="Assigned roles">
                        {profile.roles.map(formatRole).join(", ")}
                      </AccountValue>
                    </dl>
                    <p className="account-muted mt-4 text-sm">
                      No employee record is linked to this sign-in email.
                    </p>
                  </>
                )}
              </AccountCard>
            </div>
            <div className="min-w-0 space-y-5">
              <AccountCard
                title="Account permissions"
                description="Access granted by your assigned roles."
                icon={<ShieldCheck size={19} />}
              >
                {profile.permissions.length ? (
                  <div className="grid gap-2">
                    {Object.entries(
                      Object.groupBy(
                        profile.permissions,
                        (permission) => permission.split(":")[0],
                      ),
                    ).map(([group, items]) => (
                      <details
                        key={group}
                        className="account-inset rounded-lg px-3 py-2.5"
                      >
                        <summary className="flex cursor-pointer list-none items-center justify-between gap-2 text-sm font-semibold">
                          {permissionGroups[group] ?? label(group)}{" "}
                          <span className="account-muted flex items-center gap-1.5 text-xs">
                            {items?.length}{" "}
                            <ChevronRight size={14} aria-hidden="true" />
                          </span>
                        </summary>
                        <ul className="account-muted mt-2 list-disc space-y-1 pl-5 text-sm">
                          {items?.map((permission) => (
                            <li key={permission}>
                              {permissionLabel(permission)}
                            </li>
                          ))}
                        </ul>
                      </details>
                    ))}
                  </div>
                ) : (
                  <p className="account-muted text-sm">
                    No additional permissions are assigned.
                  </p>
                )}
              </AccountCard>
              <AccountCard
                title="Recent account activity"
                icon={<Clock3 size={19} />}
              >
                {profile.activity.length ? (
                  <ol className="account-activity space-y-4">
                    {profile.activity.map((event) => (
                      <li key={event.id} className="relative pl-5">
                        <p className="text-sm font-medium">
                          {actionLabels[event.action] ?? label(event.action)}
                        </p>
                        <time
                          dateTime={event.occurredAt}
                          className="account-muted mt-0.5 block text-xs"
                        >
                          {format.dateTime(event.occurredAt)}
                        </time>
                      </li>
                    ))}
                  </ol>
                ) : (
                  <p className="account-muted text-sm">
                    No recent activity is available.
                  </p>
                )}
              </AccountCard>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

function ProfileForm({
  profile,
  onCancel,
  onSaved,
}: {
  profile: StaffAccount;
  onCancel: () => void;
  onSaved: (data: StaffAccount) => void;
}) {
  const action = useInboxAction();
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    void action.run(
      (signal) =>
        crmRequest<StaffAccount>(`${accountPath}/profile`, {
          method: "PATCH",
          signal,
          body: JSON.stringify({
            fullName: values.get("fullName"),
            phone: values.get("phone"),
          }),
        }),
      onSaved,
    );
  }
  return (
    <AccountCard title="Edit profile" icon={<Pencil size={19} />}>
      <form className="space-y-4" onSubmit={submit}>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field title="Full name">
            <input
              className={inputClass}
              name="fullName"
              autoComplete="name"
              defaultValue={profile.fullName}
              required
              minLength={2}
              maxLength={160}
              disabled={action.busy}
            />
          </Field>
          <Field title="Contact phone">
            <input
              className={inputClass}
              name="phone"
              type="tel"
              autoComplete="tel"
              defaultValue={profile.phone ?? ""}
              placeholder="+234…"
              maxLength={32}
              disabled={action.busy}
            />
          </Field>
        </div>
        <AccountFeedback error={action.error} />
        <AccountFormActions busy={action.busy} onCancel={onCancel} />
      </form>
    </AccountCard>
  );
}

function PhotoEditor({
  profile,
  onCancel,
  onSaved,
}: {
  profile: StaffAccount;
  onCancel: () => void;
  onSaved: (version: string | null, message: string) => void;
}) {
  const [file, setFile] = useState<File>();
  const [preview, setPreview] = useState("");
  const [invalid, setInvalid] = useState("");
  const [removing, setRemoving] = useState(false);
  const action = useInboxAction();
  useEffect(() => {
    if (!file) return;
    const url = URL.createObjectURL(file);
    // Keep the preview scoped to this edit and revoke it on close or replacement.
    const timer = setTimeout(() => setPreview(url), 0);
    return () => {
      clearTimeout(timer);
      URL.revokeObjectURL(url);
    };
  }, [file]);

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!file || invalid) return;
    void action.run(
      (signal) =>
        crmRequest<{ avatarVersion: string }>(`${accountPath}/avatar`, {
          method: "PUT",
          signal,
          headers: { "Content-Type": file.type },
          body: file,
        }),
      (data) => onSaved(data.avatarVersion, "Profile photo updated."),
    );
  }
  function remove() {
    void action.run(
      (signal) =>
        crmRequest<{ avatarVersion: null }>(`${accountPath}/avatar`, {
          method: "DELETE",
          signal,
        }),
      () => onSaved(null, "Profile photo removed."),
    );
  }

  return (
    <AccountCard
      title="Profile photo"
      description="Choose a still JPEG, PNG or WebP image up to 2 MB."
      icon={<Camera size={19} />}
    >
      <form onSubmit={save} className="space-y-4">
        <div className="flex flex-wrap items-center gap-4">
          {file && preview ? (
            <Image
              unoptimized
              src={preview}
              width={72}
              height={72}
              className="size-[72px] rounded-full object-cover"
              alt="New profile photo preview"
            />
          ) : (
            <AccountAvatar
              name={profile.fullName}
              version={profile.avatarVersion}
              size={72}
              className="text-xl"
            />
          )}
          <Field title="Choose a photo">
            <input
              name="photo"
              type="file"
              accept="image/jpeg,image/png,image/webp"
              disabled={action.busy}
              className="block max-w-full text-sm file:mr-3 file:rounded-lg file:border-0 file:bg-[#005555] file:px-3 file:py-2 file:text-white"
              onChange={(event) => {
                const selected = event.target.files?.[0];
                const valid =
                  !!selected &&
                  ["image/jpeg", "image/png", "image/webp"].includes(
                    selected.type,
                  ) &&
                  selected.size <= 2_097_152;
                setPreview("");
                setFile(valid ? selected : undefined);
                setInvalid(
                  selected && !valid
                    ? "Choose a JPEG, PNG or WebP image up to 2 MB."
                    : "",
                );
              }}
            />
          </Field>
        </div>
        <AccountFeedback error={invalid || action.error} />
        {profile.avatarVersion && !removing && (
          <button
            type="button"
            className="account-danger text-sm font-semibold hover:underline"
            onClick={() => setRemoving(true)}
            disabled={action.busy}
          >
            Remove current photo
          </button>
        )}
        {removing && (
          <div className="account-inset space-y-2 rounded-lg p-3 text-sm">
            <p>Remove your current photo and show your initials?</p>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                className={secondaryButton}
                disabled={action.busy}
                onClick={() => setRemoving(false)}
              >
                Keep photo
              </button>
              <button
                type="button"
                className={primaryButton}
                disabled={action.busy}
                onClick={remove}
              >
                Remove photo
              </button>
            </div>
          </div>
        )}
        <div className="account-form-footer flex flex-wrap justify-end gap-2 pt-4">
          <button
            type="button"
            className={secondaryButton}
            disabled={action.busy}
            onClick={onCancel}
          >
            Cancel
          </button>
          <button
            type="submit"
            className={primaryButton}
            disabled={!file || !!invalid || action.busy}
          >
            {action.busy ? "Saving…" : "Save photo"}
          </button>
        </div>
      </form>
    </AccountCard>
  );
}
