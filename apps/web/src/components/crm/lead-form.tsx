"use client";

import { useState } from "react";
import type { FormEvent } from "react";

import Link from "next/link";
import { useRouter } from "next/navigation";

import {
  crmRequest,
  SOURCES,
  CHANNELS,
  PROPERTY_TYPES,
  PRIORITIES,
  toWatInput,
} from "@/lib/crm";

import type {
  Lead,
  Contact,
} from "@/lib/crm";

import {
  Field,
  TextField,
  SelectField,
  ErrorMessage,
  inputClass,
  primaryButton,
  secondaryButton,
} from "./crm-ui";

type Props = {
  initial?: Lead;
  onSaved?: () => void;
  onCancel?: () => void;
};

export default function LeadForm({
  initial,
  onSaved,
  onCancel,
}: Props) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const editing = Boolean(initial);

  async function submit(
    event: FormEvent<HTMLFormElement>,
  ) {
    event.preventDefault();

    if (busy) {
      return;
    }

    const form = new FormData(
      event.currentTarget,
    );

    function value(name: string) {
      return String(
        form.get(name) ?? "",
      ).trim();
    }

    setBusy(true);
    setError("");

    try {
      const followUp =
        value("nextFollowUpAt");

      const fields = {
        source: value("source"),
        channel: value("channel"),
        priority: value("priority"),

        propertyType:
          value("propertyType") || null,

        propertyInterest:
          value("propertyInterest") ||
          null,

        preferredLocation:
          value("preferredLocation") ||
          null,

        budgetMinNgn:
          value("budgetMinNgn") || null,

        budgetMaxNgn:
          value("budgetMaxNgn") || null,

        campaignName:
          value("campaignName") || null,

        nextFollowUpAt: followUp
          ? new Date(
              `${followUp}+01:00`,
            ).toISOString()
          : null,
      };

      if (initial) {
        await crmRequest(
          `/leads/${initial.id}`,
          {
            method: "PATCH",
            body: JSON.stringify(fields),
          },
        );

        onSaved?.();

        return;
      }

      const phone = value("phone");
      const email = value("email");

      if (!phone && !email) {
        throw new Error(
          "Enter a phone number or email address.",
        );
      }

      const created = await crmRequest<{
        lead: Lead;
        contact: Contact;
      }>("/leads", {
        method: "POST",

        body: JSON.stringify({
          ...fields,

          contact: {
            fullName:
              value("fullName") ||
              undefined,

            phone: phone || undefined,

            email: email || undefined,
          },

          initialNote:
            value("initialNote") ||
            undefined,
        }),
      });

      router.push(`/leads/${encodeURIComponent(created.lead.id)}`);
    } catch (error) {
      setError(
        error instanceof Error
          ? error.message
          : "Unable to save lead.",
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <form
      onSubmit={submit}
      className="space-y-6"
    >

      <ErrorMessage message={error} />

      {!editing && (

        <fieldset
          disabled={busy}
          className="space-y-5 rounded-xl border border-gray-200 bg-white p-5 sm:p-6"
        >

          <h2 className="font-semibold">
            Contact information
          </h2>

          <div className="grid gap-5 sm:grid-cols-2">

            <TextField
              title="Full name"
              name="fullName"
              placeholder="Customer name"
              maxLength={200}
            />

            <TextField
              title="Phone number"
              name="phone"
              type="tel"
              placeholder="+234..."
              maxLength={40}
            />

            <TextField
              title="Email address"
              name="email"
              type="email"
              maxLength={320}
            />

          </div>

          <p className="text-xs text-gray-500">
            A phone number or email address
            is required.
          </p>

        </fieldset>

      )}

      <fieldset
        disabled={busy}
        className="space-y-5 rounded-xl border border-gray-200 bg-white p-5 sm:p-6"
      >

        <h2 className="font-semibold">
          Property requirements
        </h2>

        <div className="grid gap-5 sm:grid-cols-2">

          <SelectField
            title="Property type"
            name="propertyType"
            options={PROPERTY_TYPES}
            defaultValue={
              initial?.propertyType ?? ""
            }
            placeholder="Select property type"
          />

          <TextField
            title="Property interest"
            name="propertyInterest"
            defaultValue={
              initial?.propertyInterest ?? ""
            }
            maxLength={255}
          />

          <TextField
            title="Preferred location"
            name="preferredLocation"
            defaultValue={
              initial?.preferredLocation ??
              ""
            }
            maxLength={255}
          />

          <SelectField
            title="Priority"
            name="priority"
            options={PRIORITIES}
            defaultValue={
              initial?.priority ?? "normal"
            }
          />

          <TextField
            title="Minimum budget (NGN)"
            name="budgetMinNgn"
            inputMode="decimal"
            placeholder="90000000"
            defaultValue={
              initial?.budgetMinNgn ?? ""
            }
          />

          <TextField
            title="Maximum budget (NGN)"
            name="budgetMaxNgn"
            inputMode="decimal"
            placeholder="120000000"
            defaultValue={
              initial?.budgetMaxNgn ?? ""
            }
          />

        </div>
      </fieldset>

      <fieldset
        disabled={busy}
        className="space-y-5 rounded-xl border border-gray-200 bg-white p-5 sm:p-6"
      >

        <h2 className="font-semibold">
          Lead source and follow-up
        </h2>

        <div className="grid gap-5 sm:grid-cols-2">

          <SelectField
            title="Lead source"
            name="source"
            options={SOURCES}
            defaultValue={
              initial?.source ?? "unknown"
            }
          />

          <SelectField
            title="Communication channel"
            name="channel"
            options={CHANNELS}
            defaultValue={
              initial?.channel ?? "other"
            }
          />

          <TextField
            title="Campaign name"
            name="campaignName"
            defaultValue={
              initial?.campaignName ?? ""
            }
            maxLength={255}
          />

          <TextField
            title="Next follow-up (WAT)"
            name="nextFollowUpAt"
            type="datetime-local"
            defaultValue={toWatInput(
              initial?.nextFollowUpAt ??
                null,
            )}
          />

        </div>

        {!editing && (
          <Field title="Initial note">
            <textarea
              name="initialNote"
              rows={4}
              maxLength={4000}
              placeholder="Record the customer's enquiry or requirements..."
              className={inputClass}
            />
          </Field>
        )}

      </fieldset>

      <div className="flex justify-end gap-3">

        {onCancel ? (
          <button
            type="button"
            disabled={busy}
            onClick={onCancel}
            className={secondaryButton}
          >
            Cancel
          </button>
        ) : (
          <Link
            href="/leads"
            className={secondaryButton}
          >
            Cancel
          </Link>
        )}

        <button
          type="submit"
          disabled={busy}
          className={primaryButton}
        >
          {busy
            ? "Saving..."
            : editing
              ? "Save changes"
              : "Create lead"}
        </button>

      </div>
    </form>
  );
}
