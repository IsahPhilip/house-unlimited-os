export type NavigationIcon =
  | "dashboard"
  | "leads"
  | "whatsapp"
  | "finance"
  | "construction"
  | "employees"
  | "reports"
  | "staff"
  | "profile"
  | "settings";

export type NavigationItem = {
  title: string;
  href: string;
  icon: NavigationIcon;
  description: string;
  permissions: readonly string[];
};

export const WHATSAPP_INBOX_HREF = "/whatsapp";
export const WHATSAPP_INBOX_PERMISSIONS = ["leads:read:assigned", "leads:read:all"] as const;
export const WHATSAPP_REVIEW_PERMISSIONS = ["whatsapp:review", "leads:read:all", "leads:update:all"] as const;

export const navigationItems: NavigationItem[] = [
  {
    title: "Dashboard",
    href: "/dashboard",
    icon: "dashboard",
    description: "Your workspace overview.",
    permissions: [],
  },
  {
    title: "Leads",
    href: "/leads",
    icon: "leads",
    description:
      "Manage enquiries, contacts, assignments and customer follow-ups.",
    permissions: [
      "leads:create",
      "leads:read:assigned",
      "leads:read:all",
    ],
  },
  {
    title: "WhatsApp Inbox",
    href: WHATSAPP_INBOX_HREF,
    icon: "whatsapp",
    description: "Read WhatsApp conversations and manage CRM follow-ups.",
    permissions: WHATSAPP_INBOX_PERMISSIONS,
  },
  {
    title: "Finance",
    href: "/finance",
    icon: "finance",
    description:
      "Record payments and manage payment verification.",
    permissions: [
      "finance:record",
      "finance:verify",
    ],
  },
  {
    title: "Construction",
    href: "/construction",
    icon: "construction",
    description:
      "Manage development projects, site progress and supervision.",
    permissions: [
      "construction:manage",
      "construction:report",
    ],
  },
  {
    title: "Employees",
    href: "/employees",
    icon: "employees",
    description:
      "Manage employee records and HR operations.",
    permissions: [
      "hr:manage",
    ],
  },
  {
    title: "Reports",
    href: "/reports",
    icon: "reports",
    description:
      "Review business performance and operational reports.",
    permissions: [
      "reports:read",
    ],
  },
  {
    title: "Staff Access",
    href: "/staff-access",
    icon: "staff",
    description:
      "Manage staff accounts, roles and system access.",
    permissions: [
      "staff:manage",
    ],
  },
  {
    title: "My Profile",
    href: "/profile",
    icon: "profile",
    description:
      "View your account information and assigned roles.",
    permissions: [],
  },
  {
    title: "Settings",
    href: "/settings",
    icon: "settings",
    description: "Manage preferences, notifications and account security.",
    permissions: [],
  },
];

export function getVisibleNavigation(
  permissions: readonly string[],
): NavigationItem[] {
  return navigationItems.filter((item) => {
    if (item.permissions.length === 0) {
      return true;
    }

    return item.permissions.some(
      (permission) =>
        permissions.includes(permission),
    );
  });
}

export function formatRole(role: string) {
  if (role === "admin") {
    return "Super Administrator";
  }

  return role
    .split("_")
    .map(
      (word) =>
        word.charAt(0).toUpperCase() +
        word.slice(1),
    )
    .join(" ");
}
