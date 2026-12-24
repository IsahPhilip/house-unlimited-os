import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import {
  RequireAnyPermission,
  RequirePermissions,
} from '../auth/access/access.decorators.js';
import type { StaffRequest } from '../auth/access/access.guard.js';
import { paginationSchema, validate } from '../crm/crm.validation.js';
import { OperationsService } from './operations.service.js';
import {
  employeeInput,
  employeeQuery,
  paymentInput,
  paymentQuery,
  paymentReview,
  projectInput,
  reportQuery,
  searchedPage,
  siteReportInput,
} from './operations.validation.js';

@Controller('operations')
export class OperationsController {
  constructor(private readonly operations: OperationsService) {}

  @Get('payments')
  @RequireAnyPermission('finance:record', 'finance:verify')
  listPayments(@Query() query: unknown) {
    return this.operations.listPayments(validate(paymentQuery, query));
  }

  @Post('payments')
  @RequirePermissions('finance:record')
  recordPayment(@Body() body: unknown, @Req() request: StaffRequest) {
    return this.operations.recordPayment(
      validate(paymentInput, body),
      request.staff!,
    );
  }

  @Patch('payments/:id/review')
  @RequirePermissions('finance:verify')
  reviewPayment(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: unknown,
    @Req() request: StaffRequest,
  ) {
    return this.operations.reviewPayment(
      id,
      validate(paymentReview, body),
      request.staff!,
    );
  }

  @Get('projects')
  @RequireAnyPermission('construction:manage', 'construction:report')
  listProjects(@Query() query: unknown, @Req() request: StaffRequest) {
    return this.operations.listProjects(
      validate(searchedPage, query),
      request.staff!,
    );
  }

  @Get('project-supervisors')
  @RequirePermissions('construction:manage')
  listSupervisors() {
    return this.operations.listSupervisors();
  }

  @Post('projects')
  @RequirePermissions('construction:manage')
  createProject(@Body() body: unknown) {
    return this.operations.saveProject(validate(projectInput, body));
  }

  @Patch('projects/:id')
  @RequirePermissions('construction:manage')
  updateProject(@Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    return this.operations.saveProject(validate(projectInput, body), id);
  }

  @Get('projects/:id/site-reports')
  @RequireAnyPermission('construction:manage', 'construction:report')
  listSiteReports(
    @Param('id', ParseUUIDPipe) id: string,
    @Query() query: unknown,
    @Req() request: StaffRequest,
  ) {
    return this.operations.listSiteReports(
      id,
      validate(paginationSchema, query),
      request.staff!,
    );
  }

  @Post('projects/:id/site-reports')
  @RequirePermissions('construction:report')
  addSiteReport(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: unknown,
    @Req() request: StaffRequest,
  ) {
    return this.operations.addSiteReport(
      id,
      validate(siteReportInput, body),
      request.staff!,
    );
  }

  @Get('employees')
  @RequirePermissions('hr:manage')
  listEmployees(@Query() query: unknown) {
    return this.operations.listEmployees(validate(employeeQuery, query));
  }

  @Post('employees')
  @RequirePermissions('hr:manage')
  createEmployee(@Body() body: unknown, @Req() request: StaffRequest) {
    return this.operations.saveEmployee(
      validate(employeeInput, body),
      request.staff!,
    );
  }

  @Patch('employees/:id')
  @RequirePermissions('hr:manage')
  updateEmployee(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: unknown,
    @Req() request: StaffRequest,
  ) {
    return this.operations.saveEmployee(
      validate(employeeInput, body),
      request.staff!,
      id,
    );
  }

  @Get('reports')
  @RequirePermissions('reports:read')
  getReports(@Query() query: unknown, @Req() request: StaffRequest) {
    return this.operations.getReports(
      validate(reportQuery, query),
      request.staff!,
    );
  }
}
