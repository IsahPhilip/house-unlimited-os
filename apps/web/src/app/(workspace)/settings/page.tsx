import type { Metadata } from "next";
import SettingsScreen from "@/components/account/settings-screen";
import type { SettingsSection } from "@/components/account/settings-screen";
import { requireStaff } from "@/lib/auth-server";

export const metadata: Metadata = { title: "Settings | House Unlimited" };

const sections = new Set([
  "general",
  "security",
  "notifications",
  "appearance",
  "privacy",
  "admin",
]);

export default async function SettingsPage({
  searchParams,
}: {
  searchParams: Promise<{ section?: string | string[] }>;
}) {
  const [staff, params] = await Promise.all([requireStaff(), searchParams]);
  const requested =
    typeof params.section === "string" ? params.section : "general";
  const section = sections.has(requested)
    ? (requested as SettingsSection)
    : "general";
  const admin = staff.permissions.includes("staff:manage");
  const leadAlerts = staff.permissions.some(
    (permission) =>
      permission === "leads:read:assigned" || permission === "leads:read:all",
  );
  return (
    <SettingsScreen
      section={section}
      admin={admin}
      email={staff.email}
      leadAlerts={leadAlerts}
    />
  );
}
