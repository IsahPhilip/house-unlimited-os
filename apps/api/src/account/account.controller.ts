import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  Headers,
  Patch,
  Put,
  Query,
  Req,
  StreamableFile,
} from '@nestjs/common';
import {
  Authenticated,
  RequirePermissions,
} from '../auth/access/access.decorators.js';
import type { StaffRequest } from '../auth/access/access.guard.js';
import { validate } from '../crm/crm.validation.js';
import { AccountService } from './account.service.js';
import {
  companyInput,
  notificationQuery,
  preferenceInput,
  profileInput,
} from './account.validation.js';

@Controller('staff/account')
@Authenticated()
export class AccountController {
  constructor(private readonly account: AccountService) {}

  @Get()
  profile(@Req() request: StaffRequest) {
    return this.account.profile(request.staff!);
  }

  @Patch('profile')
  saveProfile(@Req() request: StaffRequest, @Body() body: unknown) {
    return this.account.updateProfile(
      request.staff!,
      validate(profileInput, body),
    );
  }

  @Get('workspace')
  workspace(@Req() request: StaffRequest) {
    return this.account.workspace(request.staff!);
  }

  @Patch('preferences')
  savePreferences(@Req() request: StaffRequest, @Body() body: unknown) {
    return this.account.savePreferences(
      request.staff!,
      validate(preferenceInput, body),
    );
  }

  @Get('avatar')
  @Header('X-Content-Type-Options', 'nosniff')
  async avatar(@Req() request: StaffRequest) {
    return new StreamableFile(await this.account.getAvatar(request.staff!.id), {
      type: 'image/webp',
    });
  }

  @Put('avatar')
  upload(
    @Req() request: StaffRequest,
    @Body() body: unknown,
    @Headers('content-type') contentType?: string,
  ) {
    return this.account.saveAvatar(request.staff!.id, body, contentType);
  }

  @Delete('avatar')
  remove(@Req() request: StaffRequest) {
    return this.account.removeAvatar(request.staff!.id);
  }

  @Get('sessions')
  sessions(@Req() request: StaffRequest) {
    return this.account.sessions(request.staff!, request.staffSessionId);
  }

  @Get('export')
  @Header(
    'Content-Disposition',
    'attachment; filename="house-unlimited-account.json"',
  )
  export(@Req() request: StaffRequest) {
    return this.account.export(request.staff!);
  }

  @Get('notifications')
  notifications(@Req() request: StaffRequest, @Query() query: unknown) {
    return this.account.notifications(
      request.staff!,
      validate(notificationQuery, query).since,
    );
  }

  @Get('admin')
  @RequirePermissions('staff:manage')
  admin() {
    return this.account.admin();
  }

  @Patch('admin/company')
  @RequirePermissions('staff:manage')
  updateCompany(@Req() request: StaffRequest, @Body() body: unknown) {
    return this.account.saveCompany(
      request.staff!,
      validate(companyInput, body),
    );
  }
}
