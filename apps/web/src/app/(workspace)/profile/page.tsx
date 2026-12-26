import type { Metadata } from "next";
import ProfileScreen from "@/components/account/profile-screen";
import { requireStaff } from "@/lib/auth-server";

export const metadata: Metadata = { title: "My Profile | House Unlimited" };

export default async function ProfilePage() {
  await requireStaff();
  return <ProfileScreen />;
}
