"use client";

import {
  useTransition,
} from "react";

import {
  useRouter,
} from "next/navigation";

import {
  RefreshCw,
} from "lucide-react";

import {
  secondaryButton,
} from "@/components/crm/crm-ui";

export default function RefreshDashboard() {
  const router = useRouter();

  const [pending, startTransition] =
    useTransition();

  function refresh() {
    startTransition(() => {
      router.refresh();
    });
  }

  return (
    <button
      type="button"
      disabled={pending}
      onClick={refresh}
      className={secondaryButton}
    >
      <RefreshCw
        size={16}
        className={
          pending
            ? "animate-spin"
            : ""
        }
      />

      {pending
        ? "Refreshing..."
        : "Refresh"}
    </button>
  );
}