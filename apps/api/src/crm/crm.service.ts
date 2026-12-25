import {
  Injectable,
  BadRequestException,
  ForbiddenException,
  NotFoundException,
  ConflictException,
} from "@nestjs/common";

import {
  and,
  or,
  eq,
  ilike,
  isNull,
  desc,
  count,
  exists,
  asc,
  gte,
  lt,
  inArray,
  getTableColumns,
  sql,
  type SQL,
} from "drizzle-orm";

import {
  crmSchema,
  schema,
} from "@house-unlimited/database";

import {
  DatabaseService,
} from "../database/database.service.js";

import {
  parseRoles,
} from "../auth/access/permissions.js";

import type {
  StaffIdentity,
} from "../auth/access/access.guard.js";

import type {
  CreateLeadInput,
  UpdateLeadInput,
  LeadQuery,
  ContactQuery,
  Pagination,
  CreateActivityInput,
  UpdateStatusInput,
} from "./crm.validation.js";

const {
  crmContacts: C,
  crmLeads: L,
  crmLeadActivities: A,
} = crmSchema;

const U = schema.user;

type Db = DatabaseService["db"];

type Transaction = Parameters<
  Parameters<Db["transaction"]>[0]
>[0];

type ActivityInsert =
  typeof A.$inferInsert;

@Injectable()
export class CrmService {
  constructor(
    private readonly database: DatabaseService,
  ) {}

  private get db() {
    return this.database.db;
  }

  // ======================================
  // RECORD-LEVEL AUTHORIZATION
  // ======================================

  leadScope(
    staff: StaffIdentity,
    mode: "read" | "update",
  ) {
    const allPermission =
      mode === "read"
        ? "leads:read:all"
        : "leads:update:all";

    const assignedPermission =
      mode === "read"
        ? "leads:read:assigned"
        : "leads:update:assigned";

    if (
      staff.permissions.includes(
        allPermission,
      )
    ) {
      return isNull(L.archivedAt);
    }

    if (
      !staff.permissions.includes(
        assignedPermission,
      )
    ) {
      throw new ForbiddenException(
        "Insufficient lead permissions",
      );
    }

    return and(
      isNull(L.archivedAt),
      eq(L.assignedTo, staff.id),
    );
  }

  // ======================================
  // BUDGET VALIDATION
  // ======================================

  private validateBudget(
    min: string | null | undefined,
    max: string | null | undefined,
  ) {
    if (min == null || max == null) {
      return;
    }

    function toKobo(value: string) {
      const [whole, decimal = ""] =
        value.split(".");

      return (
        BigInt(whole) * 100n +
        BigInt(decimal.padEnd(2, "0"))
      );
    }

    if (toKobo(min) > toKobo(max)) {
      throw new BadRequestException(
        "Minimum budget cannot exceed maximum budget",
      );
    }
  }

  // ======================================
  // ACTIVITY HELPER
  // ======================================

  private async logActivity(
    tx: Transaction,
    activity: ActivityInsert,
  ) {
    await tx.insert(A).values(activity);
  }

  // ======================================
  // LOCK AN AUTHORIZED LEAD FOR UPDATE
  // ======================================

  private async lockLead(
    tx: Transaction,
    id: string,
    staff: StaffIdentity,
  ) {
    const [lead] = await tx
      .select()
      .from(L)
      .where(
        and(
          eq(L.id, id),
          this.leadScope(staff, "update"),
        ),
      )
      .for("update")
      .limit(1);

    if (!lead) {
      throw new NotFoundException(
        "Lead not found",
      );
    }

    return lead;
  }

  // ======================================
  // FIND OR CREATE A CONTACT
  // ======================================

  async findOrCreateContact(
    tx: Transaction,
    input: CreateLeadInput["contact"],
    staff: StaffIdentity,
  ) {
    const [created] = await tx
      .insert(C)
      .values({
        fullName: input.fullName,
        phoneE164: input.phone,
        email: input.email,
      })
      .onConflictDoNothing()
      .returning();

    if (created) {
      return created;
    }

    const matches = await tx
      .select()
      .from(C)
      .where(
        or(
          input.phone
            ? eq(C.phoneE164, input.phone)
            : undefined,

          input.email
            ? eq(C.email, input.email)
            : undefined,
        ),
      )
      .limit(2)
      .for("update");

    if (matches.length !== 1) {
      throw new ConflictException(
        "Contact could not be linked. Contact your CRM administrator.",
      );
    }

    const contact = matches[0];

    if (
      (input.phone &&
        input.phone !== contact.phoneE164) ||
      (input.email &&
        input.email !== contact.email)
    ) {
      throw new ConflictException(
        "Contact could not be linked. Contact your CRM administrator.",
      );
    }

    if (
      !staff.permissions.includes(
        "leads:read:all",
      )
    ) {
      const [accessibleLead] = await tx
        .select({
          id: L.id,
        })
        .from(L)
        .where(
          and(
            eq(L.contactId, contact.id),
            this.leadScope(staff, "read"),
          ),
        )
        .limit(1);

      if (!accessibleLead) {
        throw new ConflictException(
          "Contact could not be linked. Contact your CRM administrator.",
        );
      }
    }

    return contact;
  }

  // ======================================
  // CREATE LEAD
  // ======================================

  async createLead(
    input: CreateLeadInput,
    staff: StaffIdentity,
  ) {
    this.validateBudget(input.budgetMinNgn, input.budgetMaxNgn);
    const { contact: contactInput, ...leadInput } = input;
    return this.db.transaction(async (tx) => {
      const contact = await this.findOrCreateContact(tx, contactInput, staff);
      const lead = await this.createLeadForContact(tx, contact.id, leadInput, staff.id, staff.id);
      return { lead, contact };
    });
  }

  async createLeadForContact(
    tx: Transaction,
    contactId: string,
    input: Omit<CreateLeadInput, "contact">,
    actorId: string,
    assignedTo: string | null,
  ) {
    const { initialNote, ...leadFields } = input;
    this.validateBudget(leadFields.budgetMinNgn, leadFields.budgetMaxNgn);
    const [lead] = await tx.insert(L).values({
      ...leadFields,
      contactId,
      status: "new",
      assignedTo,
      assignedAt: assignedTo ? new Date() : null,
      createdBy: actorId,
    }).returning();
    await this.logActivity(tx, {
      leadId: lead.id,
      type: "created",
      description: "Lead created",
      performedBy: actorId,
      details: { assignedTo },
    });
    if (initialNote) {
      await this.logActivity(tx, {
        leadId: lead.id,
        type: "note",
        description: initialNote,
        performedBy: actorId,
      });
    }
    return lead;
  }

  // ======================================
  // LIST LEADS
  // ======================================

  async listLeads(
    query: LeadQuery,
    staff: StaffIdentity,
  ) {
    const {
      q,
      status,
      source,
      priority,
      assignment,
      page,
      limit,
    } = query;

    const search = q
      ? `%${q}%`
      : undefined;

    const conditions = and(
      this.leadScope(staff, "read"),

      status
        ? eq(L.status, status)
        : undefined,

      source
        ? eq(L.source, source)
        : undefined,

      priority
        ? eq(L.priority, priority)
        : undefined,

      assignment === "mine"
        ? eq(L.assignedTo, staff.id)
        : undefined,

      assignment === "unassigned"
        ? isNull(L.assignedTo)
        : undefined,

      search
        ? or(
            ilike(C.fullName, search),
            ilike(C.phoneE164, search),
            ilike(C.email, search),
            ilike(L.propertyInterest, search),
            ilike(L.preferredLocation, search),
          )
        : undefined,
    );

    const items = await this.db
      .select({
        lead: L,
        contact: C,
        assigneeName: U.name,
      })
      .from(L)
      .innerJoin(
        C,
        eq(L.contactId, C.id),
      )
      .leftJoin(
        U,
        eq(L.assignedTo, U.id),
      )
      .where(conditions)
      .orderBy(
        desc(L.createdAt),
        desc(L.id),
      )
      .limit(limit)
      .offset((page - 1) * limit);

    const [result] = await this.db
      .select({
        total: count(),
      })
      .from(L)
      .innerJoin(
        C,
        eq(L.contactId, C.id),
      )
      .where(conditions);

    return {
      items,
      total: result.total,
      page,
      limit,
      totalPages: Math.ceil(
        result.total / limit,
      ),
    };
  }

  // ======================================
  // SINGLE LEAD
  // ======================================

  async getLead(
    id: string,
    staff: StaffIdentity,
  ) {
    const [result] = await this.db
      .select({
        lead: L,
        contact: C,
        assigneeName: U.name,
      })
      .from(L)
      .innerJoin(
        C,
        eq(L.contactId, C.id),
      )
      .leftJoin(
        U,
        eq(L.assignedTo, U.id),
      )
      .where(
        and(
          eq(L.id, id),
          this.leadScope(staff, "read"),
        ),
      )
      .limit(1);

    if (!result) {
      throw new NotFoundException(
        "Lead not found",
      );
    }

    return result;
  }

  // ======================================
  // UPDATE LEAD DETAILS
  // ======================================

  async updateLead(
    id: string,
    input: UpdateLeadInput,
    staff: StaffIdentity,
  ) {
    return this.db.transaction(
      async (tx) => {
        const current =
          await this.lockLead(
            tx,
            id,
            staff,
          );

        const min =
          input.budgetMinNgn !== undefined
            ? input.budgetMinNgn
            : current.budgetMinNgn;

        const max =
          input.budgetMaxNgn !== undefined
            ? input.budgetMaxNgn
            : current.budgetMaxNgn;

        this.validateBudget(min, max);

        const [updated] = await tx
          .update(L)
          .set({
            ...input,
            updatedAt: new Date(),
          })
          .where(eq(L.id, id))
          .returning();

        await this.logActivity(tx, {
          leadId: id,
          type: "updated",
          description:
            "Lead details updated",
          performedBy: staff.id,
          details: {
            fields: Object.keys(input),
          },
        });

        return updated;
      },
    );
  }

  // ======================================
  // ELIGIBLE LEAD ASSIGNEES
  // ======================================

  private isEligibleAssignee(
    role: unknown,
    banned: boolean | null,
  ) {
    if (banned) {
      return false;
    }

    const roles = parseRoles(role);

    return roles.some((item) =>
      [
        "admin",
        "sales_manager",
        "sales_executive",
        "crm_officer",
      ].includes(item),
    );
  }

  async listAssignees() {
    const users = await this.db
      .select({
        id: U.id,
        name: U.name,
        role: U.role,
        banned: U.banned,
      })
      .from(U);

    return users
      .filter((item) =>
        this.isEligibleAssignee(
          item.role,
          item.banned ?? null,
        ),
      )
      .map((item) => ({
        id: item.id,
        name: item.name,
        roles: parseRoles(item.role),
      }));
  }

  // ======================================
  // ASSIGN OR REASSIGN LEAD
  // ======================================

  async assignLead(
    id: string,
    assignedTo: string | null,
    staff: StaffIdentity,
  ) {
    return this.db.transaction(
      async (tx) => {
        const current =
          await this.lockLead(
            tx,
            id,
            staff,
          );

        if (assignedTo) {
          const [assignee] = await tx
            .select({
              id: U.id,
              role: U.role,
              banned: U.banned,
            })
            .from(U)
            .where(
              eq(U.id, assignedTo),
            )
            .limit(1);

          if (
            !assignee ||
            !this.isEligibleAssignee(
              assignee.role,
              assignee.banned ?? null,
            )
          ) {
            throw new BadRequestException(
              "Invalid or inactive assignee",
            );
          }
        }

        if (
          current.assignedTo === assignedTo
        ) {
          return current;
        }

        const [updated] = await tx
          .update(L)
          .set({
            assignedTo,

            assignedAt: assignedTo
              ? new Date()
              : null,

            updatedAt: new Date(),
          })
          .where(eq(L.id, id))
          .returning();

        await this.logActivity(tx, {
          leadId: id,
          type: "assigned",

          description: assignedTo
            ? "Lead assigned"
            : "Lead unassigned",

          performedBy: staff.id,

          details: {
            previousAssignee:
              current.assignedTo,

            newAssignee: assignedTo,
          },
        });

        return updated;
      },
    );
  }

  // ======================================
  // UPDATE LEAD STATUS
  // ======================================

  async updateStatus(
    id: string,
    input: UpdateStatusInput,
    staff: StaffIdentity,
  ) {
    if (
      input.status === "converted" &&
      !staff.permissions.includes(
        "leads:update:all",
      )
    ) {
      throw new ForbiddenException(
        "Conversion requires manager approval",
      );
    }

    return this.db.transaction(
      async (tx) => {
        const current =
          await this.lockLead(
            tx,
            id,
            staff,
          );

        if (
          current.status === input.status
        ) {
          return current;
        }

        const [updated] = await tx
          .update(L)
          .set({
            status: input.status,
            updatedAt: new Date(),
          })
          .where(eq(L.id, id))
          .returning();

        await this.logActivity(tx, {
          leadId: id,
          type: "status_changed",

          description:
            "Lead status changed",

          performedBy: staff.id,

          details: {
            previousStatus:
              current.status,

            newStatus: input.status,
          },
        });

        return updated;
      },
    );
  }

  // ======================================
  // CREATE MANUAL ACTIVITY
  // ======================================

  async createActivity(
    id: string,
    input: CreateActivityInput,
    staff: StaffIdentity,
  ) {
    return this.db.transaction(async (tx) => {
      await this.lockLead(tx, id, staff);
      return this.recordActivity(tx, id, input, staff.id);
    });
  }

  // Callers authorize and lock the lead in this transaction.
  async recordActivity(
    tx: Transaction,
    id: string,
    input: CreateActivityInput,
    actorId: string,
    details?: ActivityInsert["details"],
  ) {
    const [activity] = await tx.insert(A).values({
      leadId: id,
      type: input.type,
      description: input.description,
      performedBy: actorId,
      details,
    }).returning();
    const now = new Date();
    const interactionTypes = ["phone_call", "whatsapp_message", "email", "meeting", "site_inspection"];
    await tx.update(L).set({
      updatedAt: now,
      ...(interactionTypes.includes(input.type) ? { lastContactedAt: now } : {}),
    }).where(eq(L.id, id));
    return activity;
  }

  // ======================================
  // LEAD ACTIVITY HISTORY
  // ======================================

  async listActivities(
    id: string,
    query: Pagination,
    staff: StaffIdentity,
  ) {
    await this.getLead(id, staff);

    const conditions = and(
      eq(A.leadId, id),
      this.leadScope(staff, "read"),
    );

    const items = await this.db
      .select({
        activity: {
          ...getTableColumns(A),
          details: staff.permissions.includes("whatsapp:review")
            ? A.details
            : sql<ActivityInsert["details"]>`${A.details} - 'reviewResolution'`,
        },
        performedByName: U.name,
      })
      .from(A)
      .innerJoin(
        L,
        eq(A.leadId, L.id),
      )
      .leftJoin(
        U,
        eq(A.performedBy, U.id),
      )
      .where(conditions)
      .orderBy(
        desc(A.createdAt),
        desc(A.id),
      )
      .limit(query.limit)
      .offset(
        (query.page - 1) * query.limit,
      );

    const [result] = await this.db
      .select({
        total: count(),
      })
      .from(A)
      .innerJoin(
        L,
        eq(A.leadId, L.id),
      )
      .where(conditions);

    return {
      items,
      total: result.total,
      page: query.page,
      limit: query.limit,
    };
  }

  // ======================================
  // CRM STATISTICS
  // ======================================

  async getStats(
    staff: StaffIdentity,
  ) {
    const rows = await this.db
      .select({
        status: L.status,
        total: count(),
      })
      .from(L)
      .where(
        this.leadScope(staff, "read"),
      )
      .groupBy(L.status);

    const byStatus = Object.fromEntries(
      crmSchema.leadStatusEnum.enumValues
        .map((status) => [
          status,
          0,
        ]),
    );

    for (const row of rows) {
      byStatus[row.status] = row.total;
    }

    return {
      total: rows.reduce(
        (sum, row) =>
          sum + row.total,
        0,
      ),

      byStatus,
    };
  }

  // ======================================
  // CONTACT ACCESS SCOPE
  // ======================================

  private contactScope(
    staff: StaffIdentity,
  ) {
    return exists(
      this.db
        .select({
          id: L.id,
        })
        .from(L)
        .where(
          and(
            eq(L.contactId, C.id),
            this.leadScope(staff, "read"),
          ),
        ),
    );
  }

  // ======================================
  // LIST CONTACTS
  // ======================================

  async listContacts(
    query: ContactQuery,
    staff: StaffIdentity,
  ) {
    const search = query.q
      ? `%${query.q}%`
      : undefined;

    const conditions = and(
      this.contactScope(staff),

      search
        ? or(
            ilike(C.fullName, search),
            ilike(C.phoneE164, search),
            ilike(C.email, search),
          )
        : undefined,
    );

    const items = await this.db
      .select()
      .from(C)
      .where(conditions)
      .orderBy(
        desc(C.createdAt),
        desc(C.id),
      )
      .limit(query.limit)
      .offset(
        (query.page - 1) *
          query.limit,
      );

    const [result] = await this.db
      .select({
        total: count(),
      })
      .from(C)
      .where(conditions);

    return {
      items,
      total: result.total,
      page: query.page,
      limit: query.limit,
    };
  }

  // ======================================
  // SINGLE CONTACT
  // ======================================

  async getContact(
    id: string,
    staff: StaffIdentity,
  ) {
    const [contact] = await this.db
      .select()
      .from(C)
      .where(
        and(
          eq(C.id, id),
          this.contactScope(staff),
        ),
      )
      .limit(1);

    if (!contact) {
      throw new NotFoundException(
        "Contact not found",
      );
    }

    const leads = await this.db
      .select()
      .from(L)
      .where(
        and(
          eq(L.contactId, id),
          this.leadScope(staff, "read"),
        ),
      )
      .orderBy(desc(L.createdAt));

    return {
      contact,
      leads,
    };
  }

  // ======================================
// CRM DASHBOARD AND MANAGEMENT REPORTING
// ======================================

async getDashboard(
  staff: StaffIdentity,
) {
  const now = new Date();

  // Calculate the business day in WAT.
  const watDate = new Date(
    now.getTime() + 60 * 60 * 1000,
  )
    .toISOString()
    .slice(0, 10);

  const todayStart = new Date(
    `${watDate}T00:00:00+01:00`,
  );

  const tomorrowStart = new Date(
    todayStart.getTime() +
      24 * 60 * 60 * 1000,
  );

  const scope =
    this.leadScope(staff, "read");

  const active = inArray(
    L.status,
    [
      "new",
      "contacted",
      "qualified",
      "nurturing",
    ],
  );

  const overdue = and(
    active,
    lt(L.nextFollowUpAt, now),
  )!;

  const dueToday = and(
    active,
    gte(L.nextFollowUpAt, now),
    lt(
      L.nextFollowUpAt,
      tomorrowStart,
    ),
  )!;

  const receivedToday = and(
    gte(L.createdAt, todayStart),
    lt(L.createdAt, tomorrowStart),
  )!;

  const countWhere = (
    condition: SQL,
  ) =>
    sql<number>`
      count(*) filter (
        where ${condition}
      )
    `.mapWith(Number);

  const canReport =
    staff.permissions.includes(
      "reports:read",
    ) &&
    staff.permissions.includes(
      "leads:read:all",
    );

  return this.db.transaction(
    async (tx) => {

      // ==================================
      // OVERVIEW STATISTICS
      // ==================================

      const [summary] = await tx
        .select({
          total: count(),

          active: countWhere(active),

          new: countWhere(
            eq(L.status, "new"),
          ),

          contacted: countWhere(
            eq(L.status, "contacted"),
          ),

          qualified: countWhere(
            eq(L.status, "qualified"),
          ),

          nurturing: countWhere(
            eq(L.status, "nurturing"),
          ),

          unqualified: countWhere(
            eq(L.status, "unqualified"),
          ),

          converted: countWhere(
            eq(L.status, "converted"),
          ),

          lost: countWhere(
            eq(L.status, "lost"),
          ),

          assigned: count(
            L.assignedTo,
          ),

          unassigned: countWhere(
            isNull(L.assignedTo),
          ),

          receivedToday:
            countWhere(receivedToday),

          overdue:
            countWhere(overdue),

          dueToday:
            countWhere(dueToday),
        })
        .from(L)
        .where(scope);

      // ==================================
      // PRIORITY FOLLOW-UP QUEUE
      // ==================================

      const followUps = await tx
        .select({
          id: L.id,

          contactName:
            C.fullName,

          propertyInterest:
            L.propertyInterest,

          status: L.status,

          priority: L.priority,

          assigneeName: U.name,

          nextFollowUpAt:
            L.nextFollowUpAt,
        })
        .from(L)
        .innerJoin(
          C,
          eq(L.contactId, C.id),
        )
        .leftJoin(
          U,
          eq(L.assignedTo, U.id),
        )
        .where(
          and(
            scope,
            active,
            lt(
              L.nextFollowUpAt,
              tomorrowStart,
            ),
          ),
        )
        .orderBy(
          asc(L.nextFollowUpAt),
          asc(L.id),
        )
        .limit(10);

      // ==================================
      // MANAGEMENT REPORTS
      // ==================================

      const sources = canReport
        ? await tx
            .select({
              source: L.source,

              total: count(),

              qualified: countWhere(
                eq(
                  L.status,
                  "qualified",
                ),
              ),

              converted: countWhere(
                eq(
                  L.status,
                  "converted",
                ),
              ),
            })
            .from(L)
            .where(scope)
            .groupBy(L.source)
            .orderBy(
              desc(count()),
              asc(L.source),
            )
        : null;

      const staffDistribution =
        canReport
          ? await tx
              .select({
                staffId:
                  L.assignedTo,

                name: U.name,

                total: count(),

                active:
                  countWhere(active),

                overdue:
                  countWhere(overdue),

                converted:
                  countWhere(
                    eq(
                      L.status,
                      "converted",
                    ),
                  ),
              })
              .from(L)
              .leftJoin(
                U,
                eq(
                  L.assignedTo,
                  U.id,
                ),
              )
              .where(scope)
              .groupBy(
                L.assignedTo,
                U.name,
              )
              .orderBy(desc(count()))
          : null;

      return {
        asOf: now.toISOString(),

        scope: staff.permissions.includes(
          "leads:read:all",
        )
          ? "all"
          : "assigned",

        summary: {
          total: summary.total,
          active: summary.active,

          assigned: summary.assigned,

          unassigned:
            summary.unassigned,

          receivedToday:
            summary.receivedToday,

          overdue: summary.overdue,

          dueToday: summary.dueToday,
        },

        byStatus: {
          new: summary.new,
          contacted: summary.contacted,
          qualified: summary.qualified,
          nurturing: summary.nurturing,
          unqualified: summary.unqualified,
          converted: summary.converted,
          lost: summary.lost,
        },

        followUps: followUps.map(
          (item) => ({
            ...item,

            dueState:
              item.nextFollowUpAt &&
              item.nextFollowUpAt < now
                ? "overdue"
                : "today",
          }),
        ),

        management:
          canReport
            ? {
                sources: sources ?? [],

                staff:
                  staffDistribution ?? [],
              }
            : null,
      };
    },
    {
      isolationLevel:
        "repeatable read",

      accessMode: "read only",
    },
  );
}
}
