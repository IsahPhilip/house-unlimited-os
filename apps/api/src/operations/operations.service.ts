import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { crmSchema, operationsSchema, schema } from '@house-unlimited/database';
import {
  and,
  asc,
  count,
  desc,
  eq,
  gte,
  ilike,
  isNull,
  lt,
  lte,
  or,
  sql,
  sum,
} from 'drizzle-orm';
import type { z } from 'zod';

import type { StaffIdentity } from '../auth/access/access.guard.js';
import {
  getEffectivePermissions,
  parseRoles,
} from '../auth/access/permissions.js';
import type { Pagination } from '../crm/crm.validation.js';
import { DatabaseService } from '../database/database.service.js';
import type {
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

const { employees, payments, projects, siteReports } = operationsSchema;
const { user } = schema;
const { crmLeads } = crmSchema;

@Injectable()
export class OperationsService {
  constructor(private readonly database: DatabaseService) {}

  private get db() {
    return this.database.db;
  }

  async listPayments(query: z.output<typeof paymentQuery>) {
    const { page, limit, status, q } = query;
    const condition = and(
      status ? eq(payments.status, status) : undefined,
      q
        ? or(
            ilike(payments.reference, `%${q}%`),
            ilike(payments.payer, `%${q}%`),
          )
        : undefined,
    );
    const [items, [result]] = await Promise.all([
      this.db
        .select()
        .from(payments)
        .where(condition)
        .orderBy(desc(payments.paidOn), desc(payments.id))
        .limit(limit)
        .offset((page - 1) * limit),
      this.db.select({ total: count() }).from(payments).where(condition),
    ]);
    return { items, total: result.total, page, limit };
  }

  async recordPayment(
    input: z.output<typeof paymentInput>,
    staff: StaffIdentity,
  ) {
    const [payment] = await this.db
      .insert(payments)
      .values({
        ...input,
        recordedBy: staff.id,
      })
      .onConflictDoNothing({ target: payments.reference })
      .returning();
    if (!payment)
      throw new ConflictException(
        'That payment reference has already been recorded',
      );
    return payment;
  }

  async reviewPayment(
    id: string,
    input: z.output<typeof paymentReview>,
    staff: StaffIdentity,
  ) {
    const [payment] = await this.db
      .update(payments)
      .set({
        ...input,
        reviewedBy: staff.id,
        reviewedAt: new Date(),
      })
      .where(and(eq(payments.id, id), eq(payments.status, 'pending')))
      .returning();
    if (payment) return payment;

    const [existing] = await this.db
      .select({ id: payments.id })
      .from(payments)
      .where(eq(payments.id, id));
    if (!existing) throw new NotFoundException('Payment not found');
    throw new ConflictException('This payment has already been reviewed');
  }

  private projectScope(staff: StaffIdentity) {
    return staff.permissions.includes('construction:manage')
      ? undefined
      : eq(projects.supervisorId, staff.id);
  }

  async listProjects(
    query: z.output<typeof searchedPage>,
    staff: StaffIdentity,
  ) {
    const { page, limit, q } = query;
    const condition = and(
      this.projectScope(staff),
      q
        ? or(ilike(projects.name, `%${q}%`), ilike(projects.location, `%${q}%`))
        : undefined,
    );
    const latestProgress = this.db
      .select({ completion: siteReports.percentComplete })
      .from(siteReports)
      .where(eq(siteReports.projectId, projects.id))
      .orderBy(
        desc(siteReports.reportOn),
        desc(siteReports.createdAt),
        desc(siteReports.id),
      )
      .limit(1);
    const [items, [result]] = await Promise.all([
      this.db
        .select({
          project: projects,
          supervisorName: user.name,
          progress: sql<number | null>`(${latestProgress})`,
        })
        .from(projects)
        .leftJoin(user, eq(user.id, projects.supervisorId))
        .where(condition)
        .orderBy(asc(projects.name), asc(projects.id))
        .limit(limit)
        .offset((page - 1) * limit),
      this.db.select({ total: count() }).from(projects).where(condition),
    ]);
    return { items, total: result.total, page, limit };
  }

  async listSupervisors() {
    const rows = await this.db
      .select({ id: user.id, name: user.name, role: user.role })
      .from(user)
      .where(or(eq(user.banned, false), isNull(user.banned)))
      .orderBy(asc(user.name), asc(user.id));
    return rows
      .filter(({ role }) =>
        getEffectivePermissions(parseRoles(role)).includes(
          'construction:report',
        ),
      )
      .map(({ id, name }) => ({ id, name }));
  }

  async saveProject(input: z.output<typeof projectInput>, id?: string) {
    return this.db.transaction(async (tx) => {
      const [current] = id
        ? await tx
            .select({ supervisorId: projects.supervisorId })
            .from(projects)
            .where(eq(projects.id, id))
            .for('update')
        : [];
      if (id && !current) throw new NotFoundException('Project not found');

      if (input.supervisorId && input.supervisorId !== current?.supervisorId) {
        const [supervisor] = await tx
          .select({ role: user.role, banned: user.banned })
          .from(user)
          .where(eq(user.id, input.supervisorId))
          .for('share');
        if (
          !supervisor ||
          supervisor.banned ||
          !getEffectivePermissions(parseRoles(supervisor.role)).includes(
            'construction:report',
          )
        ) {
          throw new BadRequestException(
            'Choose an active staff member with construction reporting access',
          );
        }
      }

      if (!id) {
        const [project] = await tx.insert(projects).values(input).returning();
        return project;
      }
      const [project] = await tx
        .update(projects)
        .set({ ...input, updatedAt: new Date() })
        .where(eq(projects.id, id))
        .returning();
      return project;
    });
  }

  async listSiteReports(
    projectId: string,
    { page, limit }: Pagination,
    staff: StaffIdentity,
  ) {
    return this.db.transaction(
      async (tx) => {
        const [project] = await tx
          .select({ id: projects.id })
          .from(projects)
          .where(and(eq(projects.id, projectId), this.projectScope(staff)));
        if (!project) throw new NotFoundException('Project not found');
        const condition = eq(siteReports.projectId, projectId);
        const items = await tx
          .select({ report: siteReports, authorName: user.name })
          .from(siteReports)
          .leftJoin(user, eq(user.id, siteReports.authorId))
          .where(condition)
          .orderBy(
            desc(siteReports.reportOn),
            desc(siteReports.createdAt),
            desc(siteReports.id),
          )
          .limit(limit)
          .offset((page - 1) * limit);
        const [result] = await tx
          .select({ total: count() })
          .from(siteReports)
          .where(condition);
        return { items, total: result.total, page, limit };
      },
      { isolationLevel: 'repeatable read', accessMode: 'read only' },
    );
  }

  async addSiteReport(
    projectId: string,
    input: z.output<typeof siteReportInput>,
    staff: StaffIdentity,
  ) {
    return this.db.transaction(async (tx) => {
      const [project] = await tx
        .select({ id: projects.id })
        .from(projects)
        .where(and(eq(projects.id, projectId), this.projectScope(staff)))
        .for('update');
      if (!project) throw new NotFoundException('Project not found');
      const [report] = await tx
        .insert(siteReports)
        .values({ ...input, projectId, authorId: staff.id })
        .returning();
      return report;
    });
  }

  async listEmployees(query: z.output<typeof employeeQuery>) {
    const { page, limit, status, q } = query;
    const condition = and(
      status ? eq(employees.status, status) : undefined,
      q
        ? or(
            ilike(employees.fullName, `%${q}%`),
            ilike(employees.employeeCode, `%${q}%`),
            ilike(employees.department, `%${q}%`),
            ilike(employees.jobTitle, `%${q}%`),
          )
        : undefined,
    );
    const [items, [result]] = await Promise.all([
      this.db
        .select()
        .from(employees)
        .where(condition)
        .orderBy(asc(employees.fullName), asc(employees.id))
        .limit(limit)
        .offset((page - 1) * limit),
      this.db.select({ total: count() }).from(employees).where(condition),
    ]);
    return { items, total: result.total, page, limit };
  }

  async saveEmployee(
    input: z.output<typeof employeeInput>,
    staff: StaffIdentity,
    id?: string,
  ) {
    const values = { ...input, updatedBy: staff.id };
    if (!id) {
      const [employee] = await this.db
        .insert(employees)
        .values(values)
        .onConflictDoNothing({ target: employees.employeeCode })
        .returning();
      if (!employee)
        throw new ConflictException('That employee code is already in use');
      return employee;
    }

    try {
      const [employee] = await this.db
        .update(employees)
        .set({ ...values, updatedAt: new Date() })
        .where(eq(employees.id, id))
        .returning();
      if (!employee) throw new NotFoundException('Employee not found');
      return employee;
    } catch (error) {
      if (
        error instanceof Error &&
        typeof error.cause === 'object' &&
        error.cause &&
        'constraint' in error.cause &&
        error.cause.constraint === 'hr_employees_employee_code_unique'
      ) {
        throw new ConflictException('That employee code is already in use');
      }
      throw error;
    }
  }

  async getReports(
    { from, to }: z.output<typeof reportQuery>,
    staff: StaffIdentity,
  ) {
    const has = (permission: StaffIdentity['permissions'][number]) =>
      staff.permissions.includes(permission);
    const start = new Date(`${from}T00:00:00+01:00`);
    const end = new Date(
      new Date(`${to}T00:00:00+01:00`).getTime() + 86_400_000,
    );
    const [crm, finance, construction, workforce] = await Promise.all([
      has('leads:read:all') || has('leads:read:assigned')
        ? this.db
            .select({
              source: crmLeads.source,
              status: crmLeads.status,
              total: count(),
            })
            .from(crmLeads)
            .where(
              and(
                isNull(crmLeads.archivedAt),
                gte(crmLeads.createdAt, start),
                lt(crmLeads.createdAt, end),
                has('leads:read:all')
                  ? undefined
                  : eq(crmLeads.assignedTo, staff.id),
              ),
            )
            .groupBy(crmLeads.source, crmLeads.status)
            .orderBy(crmLeads.source, crmLeads.status)
        : null,
      has('finance:record') || has('finance:verify')
        ? this.db
            .select({
              status: payments.status,
              total: count(),
              amountNgn: sum(payments.amountNgn),
            })
            .from(payments)
            .where(and(gte(payments.paidOn, from), lte(payments.paidOn, to)))
            .groupBy(payments.status)
            .orderBy(payments.status)
        : null,
      has('construction:manage') || has('construction:report')
        ? Promise.all([
            this.db
              .select({ status: projects.status, total: count() })
              .from(projects)
              .where(this.projectScope(staff))
              .groupBy(projects.status)
              .orderBy(projects.status),
            this.db
              .select({ total: count() })
              .from(siteReports)
              .innerJoin(projects, eq(projects.id, siteReports.projectId))
              .where(
                and(
                  this.projectScope(staff),
                  gte(siteReports.reportOn, from),
                  lte(siteReports.reportOn, to),
                ),
              ),
          ]).then(([byStatus, [reports]]) => ({
            byStatus,
            siteReports: reports.total,
          }))
        : null,
      has('hr:manage')
        ? Promise.all([
            this.db
              .select({ status: employees.status, total: count() })
              .from(employees)
              .groupBy(employees.status)
              .orderBy(employees.status),
            this.db
              .select({ total: count() })
              .from(employees)
              .where(
                and(gte(employees.hiredOn, from), lte(employees.hiredOn, to)),
              ),
          ]).then(([byStatus, [hired]]) => ({ byStatus, hired: hired.total }))
        : null,
    ]);
    return { from, to, crm, finance, construction, workforce };
  }
}
