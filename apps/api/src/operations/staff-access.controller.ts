import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  HttpCode,
  HttpException,
  Param,
  Patch,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import { isAPIError } from 'better-auth/api';
import { fromNodeHeaders } from 'better-auth/node';
import { z } from 'zod';

import { RequirePermissions } from '../auth/access/access.decorators.js';
import type { StaffRequest } from '../auth/access/access.guard.js';
import { parseRoles, ROLE_PERMISSIONS } from '../auth/access/permissions.js';
import type { Role } from '../auth/access/permissions.js';
import { AuthService } from '../auth/auth.service.js';
import { validate } from '../crm/crm.validation.js';
import { searchedPage } from './operations.validation.js';

const staffRoles = (Object.keys(ROLE_PERMISSIONS) as Role[]).filter(
  (role) => role !== 'user',
);
const roles = z
  .array(z.enum(staffRoles))
  .min(1)
  .max(staffRoles.length)
  .transform((value) => [...new Set(value)]);
const staffInput = z.strictObject({
  name: z.string().trim().min(1).max(160),
  email: z.string().trim().max(254).pipe(z.email()),
  password: z.string().min(12).max(128),
  roles,
});
const accessUpdate = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('roles'), roles }),
  z.strictObject({ action: z.literal('suspend') }),
  z.strictObject({ action: z.literal('restore') }),
]);

async function authRequest<T>(request: Promise<T>) {
  try {
    return await request;
  } catch (error) {
    if (
      isAPIError(error) &&
      error.statusCode >= 400 &&
      error.statusCode < 500
    ) {
      throw new HttpException(
        error.body?.message ?? 'Staff access request failed',
        error.statusCode,
      );
    }
    throw error;
  }
}

@Controller('operations/staff')
@RequirePermissions('staff:manage')
export class StaffAccessController {
  constructor(private readonly auth: AuthService) {}

  @Get()
  async list(@Query() query: unknown, @Req() request: StaffRequest) {
    const { q, page, limit } = validate(searchedPage, query);
    const result = await authRequest(
      this.auth.auth.api.listUsers({
        headers: fromNodeHeaders(request.headers),
        query: {
          limit,
          offset: (page - 1) * limit,
          sortBy: 'email',
          sortDirection: 'asc',
          ...(q
            ? {
                searchValue: q,
                searchField: q.includes('@') ? 'email' : 'name',
                searchOperator: 'contains',
              }
            : {}),
        },
      }),
    );
    return {
      items: result.users.map((user) => ({
        id: user.id,
        name: user.name,
        email: user.email,
        roles: parseRoles(user.role),
        suspended: Boolean(user.banned),
      })),
      total: result.total,
      page,
      limit,
      roles: staffRoles,
    };
  }

  @Post()
  @HttpCode(201)
  async create(@Body() body: unknown, @Req() request: StaffRequest) {
    const { roles, ...account } = validate(staffInput, body);
    const { user } = await authRequest(
      this.auth.auth.api.createUser({
        headers: fromNodeHeaders(request.headers),
        body: { ...account, role: roles },
      }),
    );
    return { id: user.id };
  }

  @Patch(':id')
  @HttpCode(204)
  async update(
    @Param('id') userId: string,
    @Body() body: unknown,
    @Req() request: StaffRequest,
  ) {
    const update = validate(accessUpdate, body);
    if (userId === request.staff!.id) {
      throw new ForbiddenException(
        'Another administrator must change your account access',
      );
    }
    const headers = fromNodeHeaders(request.headers);
    switch (update.action) {
      case 'roles':
        await authRequest(
          this.auth.auth.api.setRole({
            headers,
            body: { userId, role: update.roles },
          }),
        );
        break;
      case 'suspend':
        await authRequest(
          this.auth.auth.api.banUser({ headers, body: { userId } }),
        );
        break;
      case 'restore':
        await authRequest(
          this.auth.auth.api.unbanUser({ headers, body: { userId } }),
        );
        break;
    }
  }
}
