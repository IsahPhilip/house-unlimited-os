"use client";

import { useState } from "react";
import {
  LogOut,
  LoaderCircle,
} from "lucide-react";

import { authClient } from "@/lib/auth-client";
import { notifyWorkspaceSessionChange } from "@/lib/crm";

export default function SignOutButton({ className }: { className?: string } = {}) {
  const [loading, setLoading] = useState(false);

  const [error, setError] = useState("");

  async function handleSignOut() {
    setLoading(true);
    setError("");

    try {
      const result = await authClient.signOut();

      if (result.error) {
        throw new Error("Sign-out failed");
      }

      notifyWorkspaceSessionChange();
      window.location.replace("/login");
    } catch {
      setError(
        "Unable to sign out. Please try again.",
      );
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="space-y-2">

      <button
        onClick={handleSignOut}
        disabled={loading}
        className={className ?? "flex items-center gap-2 rounded-lg border border-gray-200 bg-white px-4 py-2 text-sm font-medium text-gray-700 transition hover:bg-gray-50 disabled:opacity-50"}
      >
        {loading ? (
          <LoaderCircle className="h-4 w-4 animate-spin" />
        ) : (
          <LogOut size={16} />
        )}

        {loading ? "Signing out..." : "Sign out"}
      </button>

      {error && (
        <p
          role="alert"
          className="text-xs text-red-600"
        >
          {error}
        </p>
      )}

    </div>
  );
}
