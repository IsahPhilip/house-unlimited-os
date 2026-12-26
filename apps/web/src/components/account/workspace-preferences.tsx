"use client";

import { createContext, useContext, useEffect, useMemo, useState } from "react";
import type { Dispatch, ReactNode, SetStateAction } from "react";
import { defaultAccountPreferences, workspaceFormatters } from "@/lib/account";
import type { WorkspaceAccount } from "@/lib/account";

type ContextValue = {
  account: WorkspaceAccount;
  setAccount: Dispatch<SetStateAction<WorkspaceAccount>>;
  format: ReturnType<typeof workspaceFormatters>;
};

const fallback: WorkspaceAccount = {
  preferences: defaultAccountPreferences,
  fullName: "",
  avatarVersion: null,
  companyName: "House Unlimited",
};
const WorkspacePreferences = createContext<ContextValue>({
  account: fallback,
  setAccount: () => {},
  format: workspaceFormatters(fallback.preferences),
});

export function WorkspacePreferencesProvider({
  initial,
  children,
}: {
  initial: WorkspaceAccount;
  children: ReactNode;
}) {
  const [account, setAccount] = useState(initial);
  const { language, timezone, dateFormat, timeFormat } = account.preferences;
  const format = useMemo(
    () => workspaceFormatters({ language, timezone, dateFormat, timeFormat }),
    [language, timezone, dateFormat, timeFormat],
  );
  useEffect(() => {
    const original = document.documentElement.lang;
    document.documentElement.lang = language;
    return () => {
      document.documentElement.lang = original;
    };
  }, [language]);
  const value = useMemo(
    () => ({ account, setAccount, format }),
    [account, format],
  );
  return (
    <WorkspacePreferences.Provider value={value}>
      {children}
    </WorkspacePreferences.Provider>
  );
}

export function useWorkspacePreferences() {
  return useContext(WorkspacePreferences);
}
