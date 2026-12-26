"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import type { FormEvent, ReactNode } from "react";
import {
  Bell,
  Building2,
  ChevronRight,
  Download,
  Globe2,
  KeyRound,
  LockKeyhole,
  Moon,
  Monitor,
  Sun,
  UserRound,
} from "lucide-react";
import { Field, inputClass, secondaryButton } from "@/components/crm/crm-ui";
import { useInboxAction } from "@/components/whatsapp/inbox-ui";
import { crmRequest } from "@/lib/crm";
import { accountPath } from "@/lib/account";
import type { AccountPreferences, WorkspaceAccount } from "@/lib/account";
import {
  AccountCard,
  AccountFeedback,
  AccountFormActions,
  AccountLoadError,
  AccountLoading,
  useAccountResource,
} from "./account-ui";
import { useWorkspacePreferences } from "./workspace-preferences";
import SecuritySettings from "./security-settings";
import AdminSettingsPanel from "./admin-settings";

const sections = [
  { id: "general", title: "General", icon: Globe2 },
  { id: "security", title: "Account & security", icon: KeyRound },
  { id: "notifications", title: "Notifications", icon: Bell },
  { id: "appearance", title: "Appearance", icon: Sun },
  { id: "privacy", title: "Privacy", icon: LockKeyhole },
  { id: "admin", title: "Administration", icon: Building2 },
] as const;
export type SettingsSection = (typeof sections)[number]["id"];

type PreferenceSection = "general" | "notifications" | "appearance" | "privacy";
type PreferenceFields = Record<string, string | boolean>;

export default function SettingsScreen({
  section,
  admin,
  email,
  leadAlerts,
}: {
  section: SettingsSection;
  admin: boolean;
  email: string;
  leadAlerts: boolean;
}) {
  const resource = useAccountResource<WorkspaceAccount>(
    `${accountPath}/workspace`,
  );
  const [saved, setSaved] = useState<AccountPreferences>();
  const { setAccount } = useWorkspacePreferences();
  const settings = saved ?? resource.query?.data?.preferences;
  const allowed = sections.filter((item) => item.id !== "admin" || admin);
  const active = allowed.find((item) => item.id === section) ?? sections[0];
  function apply(preferences: AccountPreferences) {
    setSaved(preferences);
    setAccount((current) => ({ ...current, preferences }));
  }

  return (
    <div className="account-page space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <h1 className="account-title">Settings</h1>
        <Link
          href="/profile"
          className="account-accent inline-flex items-center gap-1.5 text-sm font-semibold hover:underline"
        >
          <UserRound size={16} aria-hidden="true" /> My profile
        </Link>
      </header>
      <div className="grid items-start gap-5 lg:grid-cols-[230px_minmax(0,1fr)]">
        <nav
          aria-label="Settings sections"
          className="account-card grid grid-cols-2 gap-1 p-2 sm:grid-cols-3 lg:sticky lg:top-24 lg:grid-cols-1"
        >
          {allowed.map(({ id, title, icon: Icon }) => (
            <Link
              key={id}
              href={id === "general" ? "/settings" : `/settings?section=${id}`}
              aria-current={active.id === id ? "page" : undefined}
              className={`account-settings-nav ${active.id === id ? "account-settings-active" : ""}`}
            >
              <Icon size={17} className="shrink-0" aria-hidden="true" />
              <span className="grow">{title}</span>
              <ChevronRight
                size={14}
                className="hidden shrink-0 lg:block"
                aria-hidden="true"
              />
            </Link>
          ))}
        </nav>
        <div className="min-w-0 space-y-5" key={active.id}>
          {active.id === "security" ? (
            <SecuritySettings email={email} />
          ) : active.id === "admin" ? (
            <AdminSettingsPanel />
          ) : !settings ? (
            resource.query?.error ? (
              <AccountLoadError
                error={resource.query.error}
                retry={resource.refresh}
              />
            ) : (
              <AccountLoading
                title={
                  resource.query?.status === "offline"
                    ? "Offline · Waiting to load settings"
                    : "Loading settings"
                }
              />
            )
          ) : active.id === "general" ? (
            <General settings={settings} onSaved={apply} />
          ) : active.id === "notifications" ? (
            <Notifications
              settings={settings}
              onSaved={apply}
              enabled={leadAlerts}
            />
          ) : active.id === "appearance" ? (
            <Appearance settings={settings} onSaved={apply} />
          ) : (
            <Privacy settings={settings} onSaved={apply} />
          )}
        </div>
      </div>
    </div>
  );
}

type PreferencesProps = {
  settings: AccountPreferences;
  onSaved: (settings: AccountPreferences) => void;
};

function PreferenceForm({
  section,
  read,
  children,
  onSaved,
}: {
  section: PreferenceSection;
  read: (form: FormData) => PreferenceFields;
  children: ReactNode;
  onSaved: (settings: AccountPreferences) => void;
}) {
  const action = useInboxAction();
  const [dirty, setDirty] = useState(false);
  const [version, setVersion] = useState(0);
  const form = useRef<HTMLFormElement>(null);
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = read(new FormData(event.currentTarget));
    void action.run(
      (signal) =>
        crmRequest<AccountPreferences>(`${accountPath}/preferences`, {
          method: "PATCH",
          signal,
          body: JSON.stringify({ section, ...values }),
        }),
      (settings) => {
        onSaved(settings);
        setDirty(false);
        setVersion((value) => value + 1);
        return "Settings saved.";
      },
    );
  }
  return (
    <form
      className="space-y-4"
      onSubmit={submit}
      onChange={() => setDirty(true)}
      ref={form}
      key={version}
    >
      <fieldset className="min-w-0 space-y-4" disabled={action.busy}>
        {children}
      </fieldset>
      <AccountFeedback error={action.error} notice={action.notice} />
      <AccountFormActions
        busy={action.busy}
        disabled={!dirty}
        onCancel={() => {
          form.current?.reset();
          setDirty(false);
          action.clearFeedback();
        }}
      />
    </form>
  );
}

const timezones = [
  "Africa/Lagos",
  "Africa/Accra",
  "Africa/Abidjan",
  "Africa/Cairo",
  "Africa/Johannesburg",
  "Africa/Nairobi",
  "Europe/London",
  "Europe/Paris",
  "Europe/Lisbon",
  "America/New_York",
  "America/Chicago",
  "America/Los_Angeles",
  "Asia/Dubai",
  "Asia/Kolkata",
  "Asia/Singapore",
  "Australia/Sydney",
  "UTC",
];

function General({ settings, onSaved }: PreferencesProps) {
  return (
    <AccountCard title="General preferences" icon={<Globe2 size={19} />}>
      <PreferenceForm
        section="general"
        onSaved={onSaved}
        read={(form) =>
          Object.fromEntries(
            [
              "displayName",
              "language",
              "timezone",
              "dateFormat",
              "timeFormat",
            ].map((name) => [name, String(form.get(name) ?? "")]),
          )
        }
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <Field title="Display name">
            <input
              className={inputClass}
              name="displayName"
              maxLength={80}
              defaultValue={settings.displayName ?? ""}
              placeholder="Use your full name"
            />
          </Field>
          <Field title="Language">
            <select
              className={inputClass}
              name="language"
              defaultValue={settings.language}
            >
              <option value="en-NG">English (Nigeria)</option>
              <option value="en-GB">English (United Kingdom)</option>
              <option value="en-US">English (United States)</option>
            </select>
          </Field>
          <Field title="Time zone">
            <input
              className={inputClass}
              name="timezone"
              list="workspace-timezones"
              defaultValue={settings.timezone}
              required
              maxLength={100}
            />
            <datalist id="workspace-timezones">
              {timezones.map((value) => (
                <option key={value} value={value} />
              ))}
            </datalist>
          </Field>
          <Field title="Time format">
            <select
              className={inputClass}
              name="timeFormat"
              defaultValue={settings.timeFormat}
            >
              <option value="24h">24-hour (15:30)</option>
              <option value="12h">12-hour (3:30 PM)</option>
            </select>
          </Field>
          <Field title="Date format">
            <select
              className={inputClass}
              name="dateFormat"
              defaultValue={settings.dateFormat}
            >
              <option value="long">Long date (25 December 2026)</option>
              <option value="day-first">Day first (25/12/2026)</option>
              <option value="month-first">Month first (12/25/2026)</option>
              <option value="iso">ISO (2026-12-25)</option>
            </select>
          </Field>
        </div>
      </PreferenceForm>
    </AccountCard>
  );
}

function Toggle({
  name,
  title,
  description,
  checked,
}: {
  name: string;
  title: string;
  description: string;
  checked: boolean;
}) {
  return (
    <label className="account-toggle-row flex cursor-pointer items-center justify-between gap-4 py-3.5">
      <span className="min-w-0">
        <span className="block text-sm font-semibold">{title}</span>
        <span className="account-muted mt-1 block text-sm">{description}</span>
      </span>
      <input
        className="account-switch shrink-0"
        name={name}
        type="checkbox"
        role="switch"
        aria-label={title}
        defaultChecked={checked}
      />
    </label>
  );
}

function Notifications({
  settings,
  onSaved,
  enabled,
}: PreferencesProps & { enabled: boolean }) {
  const names = [
    "inApp",
    "newLeads",
    "whatsapp",
    "assignments",
    "followUps",
  ] as const;
  return (
    <div className="space-y-5">
      <AccountCard title="In-app notifications" icon={<Bell size={19} />}>
        {enabled ? (
          <PreferenceForm
            section="notifications"
            onSaved={onSaved}
            read={(form) =>
              Object.fromEntries(names.map((name) => [name, form.has(name)]))
            }
          >
            <div className="divide-y divide-gray-200">
              <Toggle
                name="inApp"
                title="In-app alerts"
                description="Show notifications while the workspace is open."
                checked={settings.inApp}
              />
              <Toggle
                name="newLeads"
                title="New leads"
                description="Alert me when a lead I can access is created."
                checked={settings.newLeads}
              />
              <Toggle
                name="whatsapp"
                title="WhatsApp messages"
                description="Alert me to new inbox messages. Unread badges still update."
                checked={settings.whatsapp}
              />
              <Toggle
                name="assignments"
                title="Lead assignments"
                description="Alert me when a lead is assigned to me."
                checked={settings.assignments}
              />
              <Toggle
                name="followUps"
                title="Follow-up reminders"
                description="Alert me when a follow-up comes due on a lead I can access."
                checked={settings.followUps}
              />
            </div>
          </PreferenceForm>
        ) : (
          <p className="account-muted text-sm">
            Lead and WhatsApp alerts are available to staff with CRM lead
            access.
          </p>
        )}
      </AccountCard>
      <AccountCard title="Email notifications">
        <p className="account-muted text-sm">
          Email delivery is unavailable because this workspace has no configured
          mail service.
        </p>
      </AccountCard>
    </div>
  );
}

const themes = [
  { value: "light", title: "Light", Icon: Sun },
  { value: "dark", title: "Dark", Icon: Moon },
  { value: "system", title: "System", Icon: Monitor },
] as const;

function Appearance({ settings, onSaved }: PreferencesProps) {
  return (
    <AccountCard
      title="Workspace theme"
      description="System follows your device’s appearance preference."
      icon={<Sun size={19} />}
    >
      <PreferenceForm
        section="appearance"
        onSaved={onSaved}
        read={(form) => ({ theme: String(form.get("theme")) })}
      >
        <div className="grid grid-cols-3 gap-2 sm:gap-4">
          {themes.map(({ value, title, Icon }) => (
            <label
              key={value}
              className="account-theme-choice cursor-pointer rounded-xl p-2.5 sm:p-3"
            >
              <span
                className={`account-theme-preview account-preview-${value}`}
                aria-hidden="true"
              >
                <i />
                <b />
                <b />
              </span>
              <span className="mt-3 flex items-center justify-between gap-1 text-xs font-semibold sm:text-sm">
                <span className="flex items-center gap-1.5">
                  <Icon size={15} aria-hidden="true" /> {title}
                </span>
                <input
                  className="accent-[#005555]"
                  type="radio"
                  name="theme"
                  value={value}
                  defaultChecked={settings.theme === value}
                />
              </span>
            </label>
          ))}
        </div>
      </PreferenceForm>
    </AccountCard>
  );
}

function Privacy({ settings, onSaved }: PreferencesProps) {
  const download = useInboxAction();
  function exportAccount() {
    void download.run(
      (signal) => crmRequest<unknown>(`${accountPath}/export`, { signal }),
      (data) => {
        const url = URL.createObjectURL(
          new Blob([JSON.stringify(data, null, 2)], {
            type: "application/json",
          }),
        );
        const link = document.createElement("a");
        link.href = url;
        link.download = "house-unlimited-account.json";
        link.click();
        window.setTimeout(() => URL.revokeObjectURL(url), 1_000);
        return "Account data downloaded.";
      },
    );
  }
  return (
    <div className="space-y-5">
      <AccountCard title="Privacy preferences" icon={<LockKeyhole size={19} />}>
        <PreferenceForm
          section="privacy"
          onSaved={onSaved}
          read={(form) => ({
            showWorkspaceAvatar: form.has("showWorkspaceAvatar"),
            showSessionNetwork: form.has("showSessionNetwork"),
          })}
        >
          <div className="divide-y divide-gray-200">
            <Toggle
              name="showWorkspaceAvatar"
              title="Show my photo in workspace navigation"
              description="Use your initials in the sidebar and account menu when switched off."
              checked={settings.showWorkspaceAvatar}
            />
            <Toggle
              name="showSessionNetwork"
              title="Show network addresses in my session list"
              description="Display recorded IP addresses on your own security page."
              checked={settings.showSessionNetwork}
            />
          </div>
        </PreferenceForm>
      </AccountCard>
      <AccountCard
        title="Personal data"
        description="Download your account details, preferences, and recent activity as JSON."
      >
        <div className="space-y-3">
          <button
            className={secondaryButton}
            type="button"
            disabled={download.busy}
            onClick={exportAccount}
          >
            <Download size={17} aria-hidden="true" />{" "}
            {download.busy ? "Preparing download…" : "Download account data"}
          </button>
          <AccountFeedback error={download.error} notice={download.notice} />
        </div>
      </AccountCard>
    </div>
  );
}
