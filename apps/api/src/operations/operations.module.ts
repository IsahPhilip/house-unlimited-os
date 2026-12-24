import { Module } from '@nestjs/common';

import { AuthModule } from '../auth/auth.module.js';
import { OperationsController } from './operations.controller.js';
import { OperationsService } from './operations.service.js';
import { StaffAccessController } from './staff-access.controller.js';

@Module({
  imports: [AuthModule],
  controllers: [OperationsController, StaffAccessController],
  providers: [OperationsService],
})
export class OperationsModule {}
