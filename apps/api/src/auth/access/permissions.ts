import { createAccessControl } from "better-auth/plugins/access";
import { defaultStatements } from "better-auth/plugins/admin/access";

export const PERMISSIONS = [
  "staff:manage",

  "leads:create",
  "leads:read:assigned",
  "leads:read:all",
  "leads:update:assigned",
  "leads:update:all",
  "leads:assign",
  "whatsapp:review",

  "finance:record",
  "finance:verify",

  "construction:manage",
  "construction:report",

  "hr:manage",

  "reports:read",
] as const;

export type Permission =
  (typeof PERMISSIONS)[number];

export const ROLE_PERMISSIONS = {
  admin: PERMISSIONS,

  sales_manager: [
    "leads:create",
    "leads:read:assigned",
    "leads:read:all",
    "leads:update:assigned",
    "leads:update:all",
    "leads:assign",
    "whatsapp:review",
    "reports:read",
  ],

  sales_executive: [
    "leads:create",
    "leads:read:assigned",
    "leads:update:assigned",
  ],

  crm_officer: [
    "leads:create",
    "leads:read:assigned",
    "leads:read:all",
    "leads:update:assigned",
  ],

  finance_officer: [
    "finance:record",
  ],

  construction_manager: [
    "construction:manage",
    "construction:report",
  ],

  site_supervisor: [
    "construction:report",
  ],

  hr_officer: [
    "hr:manage",
  ],

  viewer: [],

  user: [],
} as const satisfies Record<
  string,
  readonly Permission[]
>;

export type Role = keyof typeof ROLE_PERMISSIONS;

export function parseRoles(value: unknown): Role[] {
  if (typeof value !== "string") {
    return [];
  }

  return value
    .split(",")
    .map((role) => role.trim())
    .filter(
      (role): role is Role =>
        Object.prototype.hasOwnProperty.call(
          ROLE_PERMISSIONS,
          role,
        ),
    );
}

export function getEffectivePermissions(
  roles: Role[],
): Permission[] {
  const permissions = new Set<Permission>();

  for (const role of roles) {
    for (
      const permission of ROLE_PERMISSIONS[role]
    ) {
      permissions.add(permission);
    }
  }

  return [...permissions];
}

// Better Auth account-management permissions

export const accessControl =
  createAccessControl(defaultStatements);

const standardStaffRole = accessControl.newRole({});

export const authRoles = {
  admin: accessControl.newRole({
    user: [
      "create",
      "list",
      "set-role",
      "ban",
      "get",
      "update",
      "set-password",
    ],
    session: [
      "list",
      "revoke",
      "delete",
    ],
  }),

  sales_manager: standardStaffRole,
  sales_executive: standardStaffRole,
  crm_officer: standardStaffRole,
  finance_officer: standardStaffRole,
  construction_manager: standardStaffRole,
  site_supervisor: standardStaffRole,
  hr_officer: standardStaffRole,
  viewer: standardStaffRole,
  user: standardStaffRole,
};
