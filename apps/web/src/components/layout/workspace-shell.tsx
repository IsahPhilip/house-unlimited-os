"use client";

import { useState, useEffect, useRef } from "react";
import type { ReactNode } from "react";

import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";

import {
  LayoutDashboard,
  UsersRound,
  MessageSquare,
  Wallet,
  HardHat,
  ContactRound,
  ChartColumn,
  ShieldCheck,
  UserRound,
  Settings2,
  ChevronDown,
  Menu,
  X,
} from "lucide-react";

import SignOutButton from "@/components/auth/sign-out-button";
import { InboxUnreadBadge, WhatsAppUnreadProvider } from "@/components/whatsapp/inbox-data";
import { WORKSPACE_SESSION_ENDED, workspaceSessionChannel } from "@/lib/crm";
import { AccountAvatar } from "@/components/account/account-avatar";
import { useWorkspacePreferences } from "@/components/account/workspace-preferences";
import { WorkspaceNotifications } from "@/components/account/workspace-notifications";

import {
  formatRole,
  WHATSAPP_INBOX_HREF,
} from "@/lib/navigation";

import type {
  NavigationItem,
} from "@/lib/navigation";

const icons = {
  dashboard: LayoutDashboard,
  leads: UsersRound,
  whatsapp: MessageSquare,
  finance: Wallet,
  construction: HardHat,
  employees: ContactRound,
  reports: ChartColumn,
  staff: ShieldCheck,
  profile: UserRound,
  settings: Settings2,
};

type WorkspaceShellProps = {
  children: ReactNode;
  items: NavigationItem[];
  staff: {
    name: string;
    email: string;
    roles: string[];
  };
};

export default function WorkspaceShell({
  children,
  items,
  staff,
}: WorkspaceShellProps) {
  const pathname = usePathname();

  const [menuOpen, setMenuOpen] =
    useState(false);
  const [sessionEnded, setSessionEnded] = useState(false);
  const userMenu = useRef<HTMLDetailsElement>(null);
  const { account } = useWorkspacePreferences();
  const displayName = account.preferences.displayName || account.fullName || staff.name;
  const avatarVersion = account.preferences.showWorkspaceAvatar ? account.avatarVersion : null;
  const { inApp, whatsapp, newLeads, assignments, followUps, theme } = account.preferences;

  const activeItem = items.find(
    (item) =>
      pathname === item.href ||
      pathname.startsWith(`${item.href}/`),
  );

  useEffect(() => {
    function handleKeyDown(
      event: KeyboardEvent,
    ) {
      if (event.key === "Escape") {
        setMenuOpen(false);
        const menu = userMenu.current;
        if (menu?.open) {
          menu.open = false;
          menu.querySelector("summary")?.focus();
        }
      }
    }
    function closeOutside(event: PointerEvent) {
      const menu = userMenu.current;
      if (menu?.open && event.target instanceof Node && !menu.contains(event.target)) menu.open = false;
    }

    window.addEventListener(
      "keydown",
      handleKeyDown,
    );
    window.addEventListener("pointerdown", closeOutside);

    return () => {
      window.removeEventListener(
        "keydown",
        handleKeyDown,
      );
      window.removeEventListener("pointerdown", closeOutside);
    };
  }, []);

  useEffect(() => {
    const clearSession = () => setSessionEnded(true);
    const reloadSession = () => {
      clearSession();
      window.location.reload();
    };
    const revalidateRestoredPage = (event: PageTransitionEvent) => {
      if (event.persisted) reloadSession();
    };
    const channel = workspaceSessionChannel();
    channel?.addEventListener("message", reloadSession);
    window.addEventListener(WORKSPACE_SESSION_ENDED, clearSession);
    window.addEventListener("pageshow", revalidateRestoredPage);
    return () => {
      window.removeEventListener(WORKSPACE_SESSION_ENDED, clearSession);
      window.removeEventListener("pageshow", revalidateRestoredPage);
      channel?.close();
    };
  }, []);

  if (sessionEnded) {
    return <main className="p-6"><Link href="/login">Sign in to the workspace</Link></main>;
  }

  return (
    <WhatsAppUnreadProvider enabled={items.some((item) => item.href === WHATSAPP_INBOX_HREF)} notificationsEnabled={inApp && whatsapp}>
    <div className="workspace-shell min-h-screen" data-theme={theme}>
      {inApp && (newLeads || assignments || followUps) && items.some((item) => item.href === "/leads") && (
        <WorkspaceNotifications key={`${newLeads}:${assignments}:${followUps}`} />
      )}

      {/* Mobile overlay */}

      {menuOpen && (
        <button
          aria-label="Close navigation"
          onClick={() => setMenuOpen(false)}
          className="fixed inset-0 z-40 bg-black/40 lg:hidden"
        />
      )}

      {/* Sidebar */}

      <aside
        id="workspace-sidebar"
        className={`
          fixed inset-y-0 left-0 z-50
          flex w-64 flex-col
          bg-[#005555] text-white
          transition-transform duration-200
          lg:visible lg:translate-x-0
          ${
            menuOpen
              ? "visible translate-x-0"
              : "invisible -translate-x-full"
          }
        `}
      >

        <div className="flex items-center justify-between px-6 py-7">

          <Link
            href="/dashboard"
            onClick={() => setMenuOpen(false)}
            className="flex min-w-0 flex-1 items-center"
          >
            <Image
              src="/house-unlimited-logo.png"
              alt={account.companyName}
              width={400}
              height={124}
              priority
              className="h-auto w-full max-w-[190px]"
            />
          </Link>

          <button
            aria-label="Close sidebar"
            onClick={() => setMenuOpen(false)}
            className="lg:hidden"
          >
            <X size={20} />
          </button>

        </div>

        <nav
          aria-label="Main navigation"
          className="flex-1 space-y-1 overflow-y-auto px-3 py-4"
        >

          {items.map((item) => {
            const Icon = icons[item.icon];

            const active =
              pathname === item.href ||
              pathname.startsWith(
                `${item.href}/`,
              );

            return (
              <Link
                key={item.href}
                href={item.href}
                onClick={() =>
                  setMenuOpen(false)
                }
                aria-current={
                  active ? "page" : undefined
                }
                className={`
                  flex items-center gap-3
                  rounded-lg px-4 py-3
                  text-sm transition-colors
                  ${
                    active
                      ? "bg-white/15 font-semibold text-white"
                      : "text-white/75 hover:bg-white/10 hover:text-white"
                  }
                `}
              >
                <Icon size={19} />

                <span>
                  {item.title}
                </span>
                {item.href === WHATSAPP_INBOX_HREF && <InboxUnreadBadge />}

              </Link>
            );
          })}

        </nav>

        {/* Staff identity */}

        <div className="border-t border-white/15 p-4">

          <Link
            href="/profile"
            onClick={() => setMenuOpen(false)}
            className="flex items-center gap-3 rounded-lg p-2 hover:bg-white/10"
          >

            <AccountAvatar name={displayName} version={avatarVersion} size={40} className="text-sm" />

            <div className="min-w-0">
              <p className="truncate text-sm font-medium">
                {displayName}
              </p>

              <p className="truncate text-xs text-white/60">
                {staff.roles
                  .map(formatRole)
                  .join(", ")}
              </p>
            </div>

          </Link>
        </div>

      </aside>

      {/* Main workspace */}

      <div className="min-h-screen lg:pl-64">

        <header className="sticky top-0 z-30 flex min-h-[72px] items-center justify-between gap-4 border-b border-gray-200 bg-white px-4 py-3 sm:px-6">

          <div className="flex items-center gap-3">

            <button
              aria-label="Open navigation"
              aria-expanded={menuOpen}
              aria-controls="workspace-sidebar"
              onClick={() => setMenuOpen(true)}
              className="rounded-md p-2 hover:bg-gray-100 lg:hidden"
            >
              <Menu size={23} />
            </button>

            <p className="font-semibold">
              {activeItem?.title ??
                "Workspace"}
            </p>

          </div>

          <details ref={userMenu} className="relative">
            <summary aria-label="Account menu" className="account-menu-button flex cursor-pointer list-none items-center gap-2.5 rounded-lg px-2 py-1.5 hover:bg-gray-50">
              <AccountAvatar name={displayName} version={avatarVersion} size={34} className="text-xs" />
              <span className="hidden max-w-44 truncate text-sm font-semibold sm:block">{displayName}</span>
              <ChevronDown size={14} aria-hidden="true" />
            </summary>
            <div className="account-card absolute right-0 top-full mt-2 w-60 p-2 shadow-lg">
              <p className="truncate border-b border-gray-200 px-3 py-2 text-xs text-gray-500">{staff.email}</p>
              <Link href="/profile" className="account-menu-item" onClick={() => { if (userMenu.current) userMenu.current.open = false; }}>
                <UserRound size={17} aria-hidden="true" /> View profile
              </Link>
              <Link href="/settings" className="account-menu-item" onClick={() => { if (userMenu.current) userMenu.current.open = false; }}>
                <Settings2 size={17} aria-hidden="true" /> Settings
              </Link>
              <SignOutButton className="account-menu-item w-full text-left" />
            </div>
          </details>

        </header>

        <main className="mx-auto max-w-[1600px] p-4 sm:p-6 xl:p-8">

          {children}

        </main>

      </div>
    </div>
    </WhatsAppUnreadProvider>
  );
}
