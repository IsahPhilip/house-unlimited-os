"use client";

import { useState } from "react";
import type { FormEvent } from "react";
import { KeyRound, Laptop, Mail, ShieldCheck } from "lucide-react";
import {
  Field,
  inputClass,
  primaryButton,
  secondaryButton,
} from "@/components/crm/crm-ui";
import { authClient } from "@/lib/auth-client";
import { accountPath } from "@/lib/account";
import type { StaffSession } from "@/lib/account";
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

const emptyPassword = { current: "", next: "", confirm: "", revoke: true };

function deviceDescription(value: string | null) {
  if (!value) return "Unknown device";
  const browser = /Edg\//.test(value)
    ? "Edge"
    : /Firefox\//.test(value)
      ? "Firefox"
      : /Chrome\//.test(value)
        ? "Chrome"
        : /Safari\//.test(value)
          ? "Safari"
          : "Browser";
  const device = /Android/i.test(value)
    ? "Android"
    : /iPhone|iPad/i.test(value)
      ? "iOS"
      : /Windows/i.test(value)
        ? "Windows"
        : /Macintosh/i.test(value)
          ? "macOS"
          : /Linux/i.test(value)
            ? "Linux"
            : "";
  return device ? `${browser} on ${device}` : browser;
}

export default function SecuritySettings({ email }: { email: string }) {
  const { format } = useWorkspacePreferences();
  const sessions = useAccountResource<StaffSession[]>(
    `${accountPath}/sessions`,
  );
  const data = sessions.query?.data;
  const [confirm, setConfirm] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  async function revokeOthers() {
    if (signingOut) return;
    setSigningOut(true);
    setError("");
    setNotice("");
    try {
      const result = await authClient.revokeOtherSessions();
      if (result.error) {
        setError("Other devices could not be signed out. Try again.");
        return;
      }
      setConfirm(false);
      setNotice("Other devices signed out.");
      sessions.refresh();
    } catch {
      setError("Other devices could not be signed out. Try again.");
    } finally {
      setSigningOut(false);
    }
  }

  return (
    <div className="space-y-5">
      <AccountCard title="Sign-in email" icon={<Mail size={19} />}>
        <dl>
          <AccountValue label="Email address">{email}</AccountValue>
        </dl>
        <p className="account-muted mt-3 text-sm">
          Self-service email changes require verified email delivery.
        </p>
      </AccountCard>
      <PasswordForm
        onChanged={() => {
          setConfirm(false);
          sessions.refresh();
        }}
      />
      <AccountCard title="Active sessions" icon={<Laptop size={19} />}>
        {!data &&
          (sessions.query?.error ? (
            <AccountLoadError
              error={sessions.query.error}
              retry={sessions.refresh}
            />
          ) : (
            <AccountLoading title="Loading active sessions" />
          ))}
        {data?.length ? (
          <ul className="divide-y divide-gray-200">
            {[...data]
              .sort((a, b) => Number(b.current) - Number(a.current))
              .map((item, index) => (
                <li
                  key={`${item.createdAt}:${index}`}
                  className="flex items-start gap-3 py-3 first:pt-0"
                >
                  <span className="account-icon">
                    <Laptop size={17} aria-hidden="true" />
                  </span>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-sm font-semibold">
                        {deviceDescription(item.userAgent)}
                      </p>
                      {item.current && (
                        <span className="account-status">Current session</span>
                      )}
                    </div>
                    <p className="account-muted mt-1 text-xs">
                      Signed in {format.dateTime(item.createdAt)} · Expires{" "}
                      {format.dateTime(item.expiresAt)}
                    </p>
                    {item.network && (
                      <p className="account-muted mt-1 break-all text-xs">
                        Network address {item.network}
                      </p>
                    )}
                  </div>
                </li>
              ))}
          </ul>
        ) : (
          data && (
            <p className="account-muted text-sm">
              There are no active sessions to display.
            </p>
          )
        )}
        <div className="mt-3 space-y-3">
          <AccountFeedback
            error={error || (data && sessions.query?.error)}
            notice={notice}
          />
          {data?.some((item) => !item.current) &&
            (confirm ? (
              <div className="account-inset space-y-3 rounded-lg p-4">
                <p className="text-sm">
                  Sign out every other device and keep this session open?
                </p>
                <div className="flex flex-wrap gap-2">
                  <button
                    className={secondaryButton}
                    type="button"
                    disabled={signingOut}
                    onClick={() => setConfirm(false)}
                  >
                    Cancel
                  </button>
                  <button
                    className={primaryButton}
                    type="button"
                    disabled={signingOut}
                    onClick={() => void revokeOthers()}
                  >
                    {signingOut ? "Signing out…" : "Confirm sign-out"}
                  </button>
                </div>
              </div>
            ) : (
              <button
                className={secondaryButton}
                type="button"
                onClick={() => {
                  setConfirm(true);
                  setError("");
                }}
              >
                Sign out of other devices
              </button>
            ))}
        </div>
      </AccountCard>
      <AccountCard
        title="Two-factor authentication"
        icon={<ShieldCheck size={19} />}
      >
        <p className="account-muted text-sm">
          Two-factor enrollment is unavailable in the current workspace
          configuration.
        </p>
      </AccountCard>
    </div>
  );
}

function PasswordForm({ onChanged }: { onChanged: () => void }) {
  const [draft, setDraft] = useState(emptyPassword);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const dirty = !!(
    draft.current ||
    draft.next ||
    draft.confirm ||
    !draft.revoke
  );
  function cancel() {
    setDraft(emptyPassword);
    setError("");
    setNotice("");
  }
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setError("");
    setNotice("");
    if (draft.next.length < 12) {
      setError("Use at least 12 characters for the new password.");
      return;
    }
    if (draft.next !== draft.confirm) {
      setError("The new passwords do not match.");
      return;
    }
    if (draft.next === draft.current) {
      setError("Choose a password different from your current one.");
      return;
    }
    setBusy(true);
    try {
      const result = await authClient.changePassword({
        currentPassword: draft.current,
        newPassword: draft.next,
        revokeOtherSessions: draft.revoke,
      });
      if (result.error) {
        setError(
          result.error.code === "INVALID_PASSWORD"
            ? "The current password is incorrect."
            : "Your password could not be changed. Check the current password and try again.",
        );
        return;
      }
      setDraft(emptyPassword);
      setNotice("Password changed.");
      onChanged();
    } catch {
      setError("Your password could not be changed. Try again.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <AccountCard
      title="Change password"
      description="Use at least 12 characters."
      icon={<KeyRound size={19} />}
    >
      <form onSubmit={(event) => void submit(event)} className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <Field title="Current password">
              <input
                className={inputClass}
                type="password"
                name="currentPassword"
                autoComplete="current-password"
                required
                value={draft.current}
                disabled={busy}
                maxLength={128}
                onChange={(event) =>
                  setDraft({ ...draft, current: event.target.value })
                }
              />
            </Field>
          </div>
          <Field title="New password">
            <input
              className={inputClass}
              type="password"
              name="newPassword"
              autoComplete="new-password"
              required
              value={draft.next}
              disabled={busy}
              minLength={12}
              maxLength={128}
              onChange={(event) =>
                setDraft({ ...draft, next: event.target.value })
              }
            />
          </Field>
          <Field title="Confirm new password">
            <input
              className={inputClass}
              type="password"
              name="confirmPassword"
              autoComplete="new-password"
              required
              value={draft.confirm}
              disabled={busy}
              minLength={12}
              maxLength={128}
              onChange={(event) =>
                setDraft({ ...draft, confirm: event.target.value })
              }
            />
          </Field>
        </div>
        <label className="flex items-center gap-2.5 text-sm font-medium">
          <input
            type="checkbox"
            className="size-4 accent-[#005555]"
            checked={draft.revoke}
            disabled={busy}
            onChange={(event) =>
              setDraft({ ...draft, revoke: event.target.checked })
            }
          />
          Also sign out of other devices
        </label>
        <AccountFeedback error={error} notice={notice} />
        <AccountFormActions
          busy={busy}
          disabled={!dirty}
          onCancel={cancel}
          label="Change password"
        />
      </form>
    </AccountCard>
  );
}
