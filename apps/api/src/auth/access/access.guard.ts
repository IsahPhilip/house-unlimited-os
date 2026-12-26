import {
  Injectable,
  ForbiddenException,
  UnauthorizedException,
} from "@nestjs/common";

import type {
  CanActivate,
  ExecutionContext,
} from "@nestjs/common";

import { Reflector } from "@nestjs/core";
import { ConfigService } from "@nestjs/config";
import { fromNodeHeaders } from "better-auth/node";

import type { Request } from "express";

import { AuthService } from "../auth.service.js";

import { ACCESS_KEY } from "./access.decorators.js";
import type { AccessRule } from "./access.decorators.js";

import {
  parseRoles,
  getEffectivePermissions,
} from "./permissions.js";

import type {
  Role,
  Permission,
} from "./permissions.js";

export type StaffIdentity = {
  id: string;
  name: string;
  email: string;
  roles: Role[];
  permissions: Permission[];
};

export type StaffRequest = Request & {
  staff?: StaffIdentity;
  staffSessionId?: string;
};

@Injectable()
export class AccessGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly authService: AuthService,
    private readonly config: ConfigService,
  ) {}

  async canActivate(
    context: ExecutionContext,
  ): Promise<boolean> {
    const rule =
      this.reflector.getAllAndOverride<AccessRule>(
        ACCESS_KEY,
        [
          context.getHandler(),
          context.getClass(),
        ],
      );

    if (rule?.kind === "public") {
      return true;
    }

    const request = context
      .switchToHttp()
      .getRequest<StaffRequest>();

    const session =
      await this.authService.auth.api.getSession({
        headers: fromNodeHeaders(request.headers),
      });

    if (!session) {
      throw new UnauthorizedException(
        "Authentication required",
      );
    }

    if (session.user.banned) {
      throw new ForbiddenException(
        "Account access has been suspended",
      );
    }

    const roles = parseRoles(session.user.role);

    if (roles.length === 0) {
      throw new ForbiddenException(
        "No valid staff role assigned",
      );
    }

    const permissions =
      getEffectivePermissions(roles);

    request.staff = {
      id: session.user.id,
      name: session.user.name,
      email: session.user.email,
      roles,
      permissions,
    };
    request.staffSessionId = session.session.id;

    // Reject unsafe requests from untrusted origins.
    if (
      !["GET", "HEAD", "OPTIONS"].includes(
        request.method,
      )
    ) {
      const trustedOrigins = [
        new URL(
          this.config.getOrThrow<string>("WEB_ORIGIN"),
        ).origin,
        new URL(
          this.config.getOrThrow<string>(
            "BETTER_AUTH_URL",
          ),
        ).origin,
      ];

      const origin = request.headers.origin;

      if (
        !origin ||
        !trustedOrigins.includes(origin)
      ) {
        throw new ForbiddenException(
          "Untrusted request origin",
        );
      }
    }

    // Deny routes without an explicit access policy.
    if (!rule) {
      throw new ForbiddenException(
        "No access policy defined",
      );
    }

    if (rule.kind === "authenticated") {
      return true;
    }

    const hasPermission = (permission: Permission) => permissions.includes(permission);
    const allowed = rule.kind === "any-permission"
      ? rule.permissions.some(hasPermission)
      : rule.permissions.every(hasPermission);

    if (!allowed) {
      throw new ForbiddenException(
        "Insufficient permissions",
      );
    }

    return true;
  }
}
