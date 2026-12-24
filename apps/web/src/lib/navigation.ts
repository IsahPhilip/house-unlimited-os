export type NavigationIcon =
  | "dashboard"
  | "leads"
  | "whatsapp"
  | "finance"
  | "construction"
  | "employees"
  | "reports"
  | "staff"
  | "profile";

export type NavigationItem = {
  title: string;
  href: string;
  icon: NavigationIcon;
  description: string;
  permissions: readonly string[];
  status: "ready" | "planned";
};

export const navigationItems: NavigationItem[] = [
  {
    title: "Dashboard",
    href: "/dashboard",
    icon: "dashboard",
    description: "Your workspace overview.",
    permissions: [],
    status: "ready",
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
    status: "ready",
  },
  {
    title: "WhatsApp Review",
    href: "/whatsapp-review",
    icon: "whatsapp",
    description: "Review inbound WhatsApp messages.",
    permissions: ["whatsapp:review"],
    status: "ready",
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
    status: "planned",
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
    status: "planned",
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
    status: "planned",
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
    status: "planned",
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
    status: "planned",
  },
  {
    title: "My Profile",
    href: "/profile",
    icon: "profile",
    description:
      "View your account information and assigned roles.",
    permissions: [],
    status: "ready",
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
