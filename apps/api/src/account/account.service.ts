import { Injectable, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  crmSchema,
  operationsSchema,
  schema,
  staffSettingsSchema,
} from '@house-unlimited/database';
import { and, desc, eq, gt, isNull, lte, notInArray, sql } from 'drizzle-orm';

import type { StaffIdentity } from '../auth/access/access.guard.js';
import { CrmService } from '../crm/crm.service.js';
import { DatabaseService } from '../database/database.service.js';
import { encodeAvatar } from './account-avatar.js';
import type {
  CompanyInput,
  PreferenceInput,
  ProfileInput,
} from './account.validation.js';

const { user, session } = schema;
const { employees } = operationsSchema;
const { crmLeads: leads } = crmSchema;
const {
  staffPreferences: prefs,
  staffActivity: activity,
  staffAvatars: avatars,
  workspaceCompany: company,
} = staffSettingsSchema;

type StoredPreferences = typeof prefs.$inferSelect;
type ActivityAction =
  | 'profile_updated'
  | 'photo_updated'
  | 'photo_removed'
  | 'general_updated'
  | 'notifications_updated'
  | 'appearance_updated'
  | 'privacy_updated';
type NotificationKind = 'newLead' | 'assignment' | 'followUp';
type Notice = { id: string; kind: NotificationKind; at: string };

const defaultPreferences = {
  displayName: null,
  language: 'en-NG',
  timezone: 'Africa/Lagos',
  dateFormat: 'long',
  timeFormat: '24h',
  theme: 'system',
  inApp: true,
  newLeads: true,
  whatsapp: true,
  assignments: true,
  followUps: true,
  showWorkspaceAvatar: true,
  showSessionNetwork: false,
} satisfies Partial<StoredPreferences>;

function preferences(row?: StoredPreferences) {
  if (!row) return defaultPreferences;
  const {
    userId: _userId,
    phone: _phone,
    updatedAt: _updatedAt,
    ...settings
  } = row;
  return settings;
}

const defaultCompany = {
  name: 'House Unlimited',
  email: null,
  phone: null,
  address: null,
  website: null,
};

@Injectable()
export class AccountService {
  constructor(
    private readonly database: DatabaseService,
    private readonly crm: CrmService,
    private readonly config: ConfigService,
  ) {}

  private async storedPreferences(id: string) {
    return (
      await this.database.db.select().from(prefs).where(eq(prefs.userId, id))
    )[0];
  }

  private async workspaceCompany() {
    const [record] = await this.database.db
      .select({
        name: company.name,
        email: company.email,
        phone: company.phone,
        address: company.address,
        website: company.website,
      })
      .from(company)
      .where(eq(company.id, 1));
    return record ?? defaultCompany;
  }

  private async avatarVersion(id: string) {
    const [avatar] = await this.database.db
      .select({ updatedAt: avatars.updatedAt })
      .from(avatars)
      .where(eq(avatars.userId, id));
    return avatar?.updatedAt ?? null;
  }

  async workspace(staff: StaffIdentity) {
    const [row, avatarVersion, identity] = await Promise.all([
      this.storedPreferences(staff.id),
      this.avatarVersion(staff.id),
      this.workspaceCompany(),
    ]);
    return {
      preferences: preferences(row),
      fullName: staff.name,
      avatarVersion,
      companyName: identity.name,
    };
  }

  async profile(staff: StaffIdentity) {
    const [identity] = await this.database.db
      .select({
        fullName: user.name,
        email: user.email,
        emailVerified: user.emailVerified,
        createdAt: user.createdAt,
        banned: user.banned,
      })
      .from(user)
      .where(eq(user.id, staff.id));
    if (!identity) throw new NotFoundException('Staff account not found');
    const [employmentMatches, saved, avatarVersion, accountEvents, signIns] =
      await Promise.all([
        this.database.db
          .select({
            employeeCode: employees.employeeCode,
            fullName: employees.fullName,
            workEmail: employees.workEmail,
            department: employees.department,
            jobTitle: employees.jobTitle,
            hiredOn: employees.hiredOn,
            status: employees.status,
          })
          .from(employees)
          .where(
            sql`lower(trim(${employees.workEmail})) = lower(${identity.email})`,
          )
          .limit(2),
        this.storedPreferences(staff.id),
        this.avatarVersion(staff.id),
        this.database.db
          .select({
            id: activity.id,
            action: activity.action,
            occurredAt: activity.occurredAt,
          })
          .from(activity)
          .where(eq(activity.userId, staff.id))
          .orderBy(desc(activity.occurredAt), desc(activity.id))
          .limit(12),
        this.database.db
          .select({ occurredAt: session.createdAt })
          .from(session)
          .where(
            and(eq(session.userId, staff.id), isNull(session.impersonatedBy)),
          )
          .orderBy(desc(session.createdAt))
          .limit(12),
      ]);
    const signInEvents = signIns.map(({ occurredAt }, index) => ({
      id: `sign-in-${index}`,
      occurredAt,
      action: 'signed_in',
    }));
    const { banned, ...publicIdentity } = identity;
    return {
      ...publicIdentity,
      status: banned ? 'suspended' : 'active',
      phone: saved?.phone ?? null,
      roles: staff.roles,
      permissions: staff.permissions,
      avatarVersion,
      employment: employmentMatches.length === 1 ? employmentMatches[0] : null,
      lastLoginAt: signIns[0]?.occurredAt ?? null,
      activity: [...accountEvents, ...signInEvents]
        .sort((a, b) => b.occurredAt.getTime() - a.occurredAt.getTime())
        .slice(0, 12),
    };
  }

  async updateProfile(staff: StaffIdentity, input: ProfileInput) {
    await this.database.db.transaction(async (tx) => {
      const values = { phone: input.phone, updatedAt: new Date() };
      await tx
        .update(user)
        .set({ name: input.fullName, updatedAt: values.updatedAt })
        .where(eq(user.id, staff.id));
      await tx
        .insert(prefs)
        .values({ userId: staff.id, ...values })
        .onConflictDoUpdate({ target: prefs.userId, set: values });
      await tx
        .insert(activity)
        .values({ userId: staff.id, action: 'profile_updated' });
    });
    return this.profile(staff);
  }

  async savePreferences(
    staff: StaffIdentity,
    { section, ...fields }: PreferenceInput,
  ) {
    const action: ActivityAction = `${section}_updated`;
    const row = await this.database.db.transaction(async (tx) => {
      const values = { ...fields, updatedAt: new Date() };
      const [saved] = await tx
        .insert(prefs)
        .values({ userId: staff.id, ...values })
        .onConflictDoUpdate({ target: prefs.userId, set: values })
        .returning();
      await tx.insert(activity).values({ userId: staff.id, action });
      return saved;
    });
    return preferences(row);
  }

  async getAvatar(id: string) {
    const [avatar] = await this.database.db
      .select({ photo: avatars.photo })
      .from(avatars)
      .where(eq(avatars.userId, id));
    if (!avatar) throw new NotFoundException('Profile photo not found');
    return avatar.photo;
  }

  async saveAvatar(id: string, input: unknown, contentType?: string) {
    const photo = await encodeAvatar(input, contentType);
    const updatedAt = new Date();
    await this.database.db.transaction(async (tx) => {
      await tx
        .insert(avatars)
        .values({ userId: id, photo, updatedAt })
        .onConflictDoUpdate({
          target: avatars.userId,
          set: { photo, updatedAt },
        });
      await tx.insert(activity).values({ userId: id, action: 'photo_updated' });
    });
    return { avatarVersion: updatedAt };
  }

  async removeAvatar(id: string) {
    await this.database.db.transaction(async (tx) => {
      const [deleted] = await tx
        .delete(avatars)
        .where(eq(avatars.userId, id))
        .returning({ id: avatars.userId });
      if (deleted)
        await tx
          .insert(activity)
          .values({ userId: id, action: 'photo_removed' });
    });
    return { avatarVersion: null };
  }

  async sessions(staff: StaffIdentity, currentSessionId?: string) {
    const settings = preferences(await this.storedPreferences(staff.id));
    const rows = await this.database.db
      .select({
        id: session.id,
        userAgent: session.userAgent,
        createdAt: session.createdAt,
        expiresAt: session.expiresAt,
        ...(settings.showSessionNetwork ? { network: session.ipAddress } : {}),
      })
      .from(session)
      .where(
        and(eq(session.userId, staff.id), gt(session.expiresAt, new Date())),
      )
      .orderBy(desc(session.createdAt));
    return rows.map(({ id, ...row }) => ({
      ...row,
      current: id === currentSessionId,
    }));
  }

  async export(staff: StaffIdentity) {
    const [profile, saved] = await Promise.all([
      this.profile(staff),
      this.storedPreferences(staff.id),
    ]);
    return { exportedAt: new Date(), profile, preferences: preferences(saved) };
  }

  async admin() {
    return {
      company: await this.workspaceCompany(),
      integrations: {
        whatsappWebhook: this.config.get('WHATSAPP_WEBHOOK_ENABLED') === 'true',
        whatsappLeadProcessing:
          this.config.get('WHATSAPP_PROCESSOR_ENABLED') === 'true',
        whatsappOutbound:
          this.config.get('WHATSAPP_OUTBOUND_ENABLED') === 'true',
        whatsappMode:
          this.config.get<string>('WHATSAPP_OUTBOUND_MODE', 'mock') === 'test'
            ? 'test'
            : 'mock',
        whatsappAutomation:
          this.config.get('WHATSAPP_AUTOMATION_ENABLED') === 'true',
      },
    };
  }

  async saveCompany(staff: StaffIdentity, input: CompanyInput) {
    const values = { ...input, updatedBy: staff.id, updatedAt: new Date() };
    await this.database.db
      .insert(company)
      .values(values)
      .onConflictDoUpdate({ target: company.id, set: values });
    return this.workspaceCompany();
  }

  async notifications(staff: StaffIdentity, since?: string) {
    const now = new Date();
    const items: Notice[] = [];
    if (
      !since ||
      !staff.permissions.some(
        (permission) =>
          permission === 'leads:read:assigned' ||
          permission === 'leads:read:all',
      )
    ) {
      return { asOf: now, items };
    }
    const settings = preferences(await this.storedPreferences(staff.id));
    if (!settings.inApp) return { asOf: now, items };
    const lower = new Date(
      Math.max(Date.parse(since), now.getTime() - 86_400_000),
    );
    const scope = this.crm.leadScope(staff, 'read');
    const range = (
      at:
        | typeof leads.createdAt
        | typeof leads.assignedAt
        | typeof leads.nextFollowUpAt,
    ) => and(gt(at, lower), lte(at, now));
    const append = (
      kind: NotificationKind,
      rows: { id: string; at: Date | null }[],
    ) => {
      for (const { id, at } of rows) {
        if (at)
          items.push({
            id: `${kind}:${id}:${at.toISOString()}`,
            kind,
            at: at.toISOString(),
          });
      }
    };
    const [newLeads, assignments, followUps] = await Promise.all([
      settings.newLeads
        ? this.database.db
            .select({ id: leads.id, at: leads.createdAt })
            .from(leads)
            .where(and(scope, range(leads.createdAt)))
            .orderBy(desc(leads.createdAt))
            .limit(20)
        : [],
      settings.assignments
        ? this.database.db
            .select({ id: leads.id, at: leads.assignedAt })
            .from(leads)
            .where(
              and(
                scope,
                eq(leads.assignedTo, staff.id),
                range(leads.assignedAt),
              ),
            )
            .orderBy(desc(leads.assignedAt))
            .limit(20)
        : [],
      settings.followUps
        ? this.database.db
            .select({ id: leads.id, at: leads.nextFollowUpAt })
            .from(leads)
            .where(
              and(
                scope,
                notInArray(leads.status, ['converted', 'lost', 'unqualified']),
                range(leads.nextFollowUpAt),
              ),
            )
            .orderBy(desc(leads.nextFollowUpAt))
            .limit(20)
        : [],
    ]);
    append('newLead', newLeads);
    append('assignment', assignments);
    append('followUp', followUps);
    return { asOf: now, items };
  }
}
