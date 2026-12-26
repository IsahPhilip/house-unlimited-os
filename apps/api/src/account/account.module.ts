import { Module } from '@nestjs/common';
import { CrmModule } from '../crm/crm.module.js';
import { AccountController } from './account.controller.js';
import { AccountService } from './account.service.js';

@Module({
  imports: [CrmModule],
  controllers: [AccountController],
  providers: [AccountService],
})
export class AccountModule {}
