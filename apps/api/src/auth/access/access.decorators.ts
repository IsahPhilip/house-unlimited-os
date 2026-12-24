import { SetMetadata } from "@nestjs/common";
import type { Permission } from "./permissions.js";

export const ACCESS_KEY = "house-unlimited.access";

export type AccessRule =
  | {
      kind: "public";
    }
  | {
      kind: "authenticated";
    }
  | {
      kind: "permissions" | "any-permission";
      permissions: Permission[];
    };

export const Public = () =>
  SetMetadata(ACCESS_KEY, {
    kind: "public",
  } satisfies AccessRule);

export const RequireAnyPermission = (first: Permission, ...rest: Permission[]) =>
  SetMetadata(ACCESS_KEY, {
    kind: "any-permission",
    permissions: [first, ...rest],
  } satisfies AccessRule);

export const Authenticated = () =>
  SetMetadata(ACCESS_KEY, {
    kind: "authenticated",
  } satisfies AccessRule);

export const RequirePermissions = (
  first: Permission,
  ...rest: Permission[]
) =>
  SetMetadata(ACCESS_KEY, {
    kind: "permissions",
    permissions: [first, ...rest],
  } satisfies AccessRule);
