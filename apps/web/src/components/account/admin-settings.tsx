"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import type { FormEvent } from "react";
import { Building2, ChevronRight, Plug, ShieldCheck } from "lucide-react";
import { Field, inputClass } from "@/components/crm/crm-ui";
import { useInboxAction } from "@/components/whatsapp/inbox-ui";
import { crmRequest } from "@/lib/crm";
import { accountPath } from "@/lib/account";
import type { AdminSettings, CompanySettings } from "@/lib/account";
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
import AutomationSettings from "./automation-settings";

export default function AdminSettingsPanel() {
  const resource = useAccountResource<AdminSettings>(`${accountPath}/admin`);
  const data = resource.query?.data;
  if (!data)
    return resource.query?.error ? (
      <AccountLoadError error={resource.query.error} retry={resource.refresh} />
    ) : (
      <AccountLoading title="Loading administrative settings" />
    );

  const integration = data.integrations;
  return (
    <div className="space-y-5">
      <CompanyForm initial={data.company} />
      <AccountCard
        title="User and permission management"
        icon={<ShieldCheck size={19} />}
      >
        <div className="grid gap-2 sm:grid-cols-2">
          <Link href="/staff-access" className="account-management-link">
            <span>
              <strong className="block text-sm">Staff access</strong>
              <span className="account-muted text-xs">
                Manage accounts and assigned roles
              </span>
            </span>
            <ChevronRight size={17} aria-hidden="true" />
          </Link>
          <Link href="/employees" className="account-management-link">
            <span>
              <strong className="block text-sm">Employee records</strong>
              <span className="account-muted text-xs">
                Manage HR and employment information
              </span>
            </span>
            <ChevronRight size={17} aria-hidden="true" />
          </Link>
        </div>
      </AccountCard>
      <AccountCard
        title="Integrations"
        description="Configuration for this API environment."
        icon={<Plug size={19} />}
      >
        <dl className="grid gap-5 sm:grid-cols-2">
          <AccountValue label="WhatsApp webhooks">
            {integration.whatsappWebhook ? "Enabled" : "Disabled"}
          </AccountValue>
          <AccountValue label="Inbound lead processing">
            {integration.whatsappLeadProcessing ? "Enabled" : "Disabled"}
          </AccountValue>
          <AccountValue label="Outbound WhatsApp">
            {integration.whatsappOutbound ? "Enabled" : "Disabled"}
          </AccountValue>
          <AccountValue label="Outbound mode">
            {integration.whatsappMode === "mock" ? "Mock" : "Meta test"}
          </AccountValue>
        </dl>
      </AccountCard>
      <AutomationSettings globallyEnabled={integration.whatsappAutomation} />
    </div>
  );
}

function CompanyForm({ initial }: { initial: CompanySettings }) {
  const { setAccount } = useWorkspacePreferences();
  const [data, setData] = useState(initial);
  const [dirty, setDirty] = useState(false);
  const form = useRef<HTMLFormElement>(null);
  const action = useInboxAction();
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const input = new FormData(event.currentTarget);
    const payload = Object.fromEntries(
      ["name", "email", "phone", "website", "address"].map((key) => [
        key,
        input.get(key),
      ]),
    );
    void action.run(
      (signal) =>
        crmRequest<CompanySettings>(`${accountPath}/admin/company`, {
          method: "PATCH",
          signal,
          body: JSON.stringify(payload),
        }),
      (value) => {
        setData(value);
        setDirty(false);
        setAccount((current) => ({ ...current, companyName: value.name }));
        return "Company information updated.";
      },
    );
  }
  return (
    <AccountCard title="Company information" icon={<Building2 size={19} />}>
      <form
        ref={form}
        onChange={() => setDirty(true)}
        onSubmit={submit}
        className="space-y-4"
      >
        <fieldset
          disabled={action.busy}
          className="grid min-w-0 gap-4 sm:grid-cols-2"
        >
          <Field title="Company name">
            <input
              className={inputClass}
              name="name"
              required
              maxLength={120}
              defaultValue={data.name}
            />
          </Field>
          <Field title="Company email">
            <input
              className={inputClass}
              name="email"
              type="email"
              maxLength={254}
              defaultValue={data.email ?? ""}
            />
          </Field>
          <Field title="Company phone">
            <input
              className={inputClass}
              name="phone"
              type="tel"
              maxLength={32}
              defaultValue={data.phone ?? ""}
            />
          </Field>
          <Field title="Website">
            <input
              className={inputClass}
              name="website"
              type="url"
              maxLength={500}
              defaultValue={data.website ?? ""}
            />
          </Field>
          <div className="sm:col-span-2">
            <Field title="Office address">
              <input
                className={inputClass}
                name="address"
                maxLength={240}
                defaultValue={data.address ?? ""}
              />
            </Field>
          </div>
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
    </AccountCard>
  );
}
