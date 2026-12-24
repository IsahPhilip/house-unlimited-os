import { execFile } from 'node:child_process';
import { createHmac, randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

import type { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { SchedulerRegistry } from '@nestjs/schedule';
import { Test } from '@nestjs/testing';
import {
  createDatabase,
  crmSchema,
  sql,
  whatsappSchema,
} from '@house-unlimited/database';
import { count, eq, inArray } from 'drizzle-orm';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import request from 'supertest';

import { AuthService } from '../dist/auth/auth.service.js';
import { configureHttp } from '../dist/config/http.js';
import { WhatsAppConversationService } from '../dist/whatsapp/whatsapp-conversation.service.js';
import { WhatsAppProcessorService } from '../dist/whatsapp/whatsapp-processor.service.js';

const migrationsFolder = fileURLToPath(
  new URL('../../../packages/database/drizzle/', import.meta.url),
);
const webOrigin = 'http://localhost:3000';
const appSecret = randomBytes(24).toString('hex');
const password = randomBytes(20).toString('hex');
const wabaId = '12345678';
const phoneNumberId = '87654321';
const {
  whatsappInboundMessages: inbound,
  whatsappConversations: conversations,
  whatsappMessageReads: reads,
} = whatsappSchema;
const { crmContacts, crmLeadActivities, crmLeads } = crmSchema;

describe('Workspace API', () => {
  let app: INestApplication;
  let adminDb: ReturnType<typeof createDatabase>;
  let testDb: ReturnType<typeof createDatabase>;
  let testDatabaseUrl: string;
  let processor: WhatsAppProcessorService;
  let managerCookie: string;
  let agentCookie: string;
  let agentId: string;
  let managerId: string;
  const databaseName = `house_unlimited_test_${randomBytes(8).toString('hex')}`;
  let databaseCreated = false;

  beforeAll(async () => {
    const config = process.env.TEST_DATABASE_URL;
    if (!config)
      throw new Error('Set TEST_DATABASE_URL to a local PostgreSQL instance.');
    const adminUrl = new URL(config);
    if (!['localhost', '127.0.0.1', '[::1]'].includes(adminUrl.hostname)) {
      throw new Error('Integration tests require a loopback PostgreSQL host.');
    }

    adminDb = createDatabase(adminUrl.href);
    await adminDb.db.execute(
      sql`CREATE DATABASE ${sql.identifier(databaseName)}`,
    );
    databaseCreated = true;
    const testUrl = new URL(adminUrl);
    testUrl.pathname = `/${databaseName}`;
    testDatabaseUrl = testUrl.href;
    testDb = createDatabase(testDatabaseUrl);
    await migrate(testDb.db, { migrationsFolder });

    vi.stubEnv('NODE_ENV', 'test');
    vi.stubEnv('DATABASE_URL', testUrl.href);
    vi.stubEnv('BETTER_AUTH_URL', webOrigin);
    vi.stubEnv('BETTER_AUTH_SECRET', randomBytes(32).toString('hex'));
    vi.stubEnv('WEB_ORIGIN', webOrigin);
    vi.stubEnv('WHATSAPP_WEBHOOK_ENABLED', 'true');
    vi.stubEnv('WHATSAPP_PROCESSOR_ENABLED', 'true');
    vi.stubEnv('WHATSAPP_APP_SECRET', appSecret);
    vi.stubEnv(
      'WHATSAPP_WEBHOOK_VERIFY_TOKEN',
      randomBytes(24).toString('hex'),
    );
    vi.stubEnv('WHATSAPP_WABA_ID', wabaId);
    vi.stubEnv('WHATSAPP_PHONE_NUMBER_ID', phoneNumberId);

    const { AppModule } = await import('../dist/app.module.js');
    const fixture = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = fixture.createNestApplication({ bodyParser: false });
    configureHttp(app);
    await app.init();
    app.get(SchedulerRegistry).deleteCronJob('whatsapp-inbound-processor');
    processor = app.get(WhatsAppProcessorService);

    const manager = await createStaff('sales_manager');
    managerCookie = manager.cookie;
    managerId = manager.id;
    const agent = await createStaff('sales_executive');
    agentCookie = agent.cookie;
    agentId = agent.id;
  }, 30_000);

  afterAll(async () => {
    try {
      await app?.close();
      await testDb?.pool.end();
      if (databaseCreated) {
        await adminDb.db.execute(
          sql`DROP DATABASE ${sql.identifier(databaseName)}`,
        );
      }
    } finally {
      await adminDb?.pool.end();
      vi.unstubAllEnvs();
    }
  });

  async function createStaff(
    role:
      | 'admin'
      | 'sales_manager'
      | 'sales_executive'
      | 'finance_officer'
      | 'site_supervisor'
      | 'hr_officer',
  ) {
    const email = `${role}@example.test`;
    const { user } = await app.get(AuthService).auth.api.createUser({
      body: { email, name: role, role, password },
    });
    return { id: user.id, cookie: await signIn(email) };
  }

  async function signIn(email: string) {
    const response = await request(app.getHttpServer())
      .post('/api/auth/sign-in/email')
      .set('Origin', webOrigin)
      .send({ email, password })
      .expect(200);
    const cookies = response.get('Set-Cookie');
    if (!Array.isArray(cookies) || cookies.length === 0)
      throw new Error('Sign-in did not establish a session.');
    return cookies.map((cookie) => cookie.split(';')[0]).join('; ');
  }

  function operation(
    method: 'get' | 'post' | 'patch',
    path: string,
    cookie: string,
  ) {
    return request(app.getHttpServer())
      [method](`/operations${path}`)
      .set('Cookie', cookie)
      .set('Origin', webOrigin);
  }

  describe('Business operations', () => {
    let admin: { id: string; cookie: string };
    const day = '2026-01-15';

    beforeAll(async () => {
      admin = await createStaff('admin');
    });

    it('records payments once and reserves a single review decision for verifiers', async () => {
      const finance = await createStaff('finance_officer');
      const input = {
        reference: 'pay-e2e-01',
        payer: 'Test payer',
        amountNgn: '650000.47',
        method: 'bank_transfer',
        paidOn: day,
      };
      const { body: payment } = await operation(
        'post',
        '/payments',
        finance.cookie,
      )
        .send(input)
        .expect(201);
      expect(payment).toMatchObject({
        status: 'pending',
        amountNgn: '650000.47',
        recordedBy: finance.id,
      });
      await operation('post', '/payments', finance.cookie)
        .send({ ...input, reference: 'PAY-E2E-01' })
        .expect(409);
      await operation('get', '/payments', agentCookie).expect(403);
      const reviewPath = `/payments/${payment.id}/review`;
      await operation('patch', reviewPath, finance.cookie)
        .send({ status: 'verified' })
        .expect(403);
      await operation('patch', reviewPath, admin.cookie)
        .send({ status: 'rejected' })
        .expect(400);
      const results = await Promise.all([
        operation('patch', reviewPath, admin.cookie).send({
          status: 'verified',
        }),
        operation('patch', reviewPath, admin.cookie).send({
          status: 'verified',
        }),
      ]);
      expect(results.map(({ status }) => status).sort((a, b) => a - b)).toEqual(
        [200, 409],
      );
      const listed = await operation(
        'get',
        '/payments?status=verified',
        finance.cookie,
      )
        .expect('Cache-Control', 'private, no-store')
        .expect(200);
      expect(listed.body.items).toEqual([
        expect.objectContaining({ id: payment.id, reviewedBy: admin.id }),
      ]);
    });

    it('scopes projects and progress to assigned supervisors and keeps the latest dated report', async () => {
      const supervisor = await createStaff('site_supervisor');
      const input = {
        name: 'Test development',
        location: 'Victoria Island',
        status: 'in_progress',
      };
      const { body: assigned } = await operation(
        'post',
        '/projects',
        admin.cookie,
      )
        .send({ ...input, supervisorId: supervisor.id })
        .expect(201);
      const { body: other } = await operation('post', '/projects', admin.cookie)
        .send({ ...input, name: 'Other development', supervisorId: null })
        .expect(201);
      const reports = `/projects/${assigned.id}/site-reports`;
      const report = {
        reportOn: day,
        percentComplete: 65,
        notes: 'Slab poured',
      };
      await operation(
        'post',
        `/projects/${other.id}/site-reports`,
        supervisor.cookie,
      )
        .send(report)
        .expect(404);
      await operation('post', reports, supervisor.cookie)
        .send(report)
        .expect(201);
      await operation('post', reports, supervisor.cookie)
        .send({ ...report, reportOn: '2026-01-14', percentComplete: 20 })
        .expect(201);
      await operation('patch', `/projects/${assigned.id}`, supervisor.cookie)
        .send({ ...input, supervisorId: null })
        .expect(403);
      const listed = await operation(
        'get',
        '/projects',
        supervisor.cookie,
      ).expect(200);
      expect(listed.body.items).toEqual([
        expect.objectContaining({
          project: expect.objectContaining({ id: assigned.id }),
          progress: 65,
        }),
      ]);
      expect(
        (await operation('get', reports, supervisor.cookie).expect(200)).body
          .total,
      ).toBe(2);
      await operation('patch', `/projects/${assigned.id}`, admin.cookie)
        .send({ ...input, supervisorId: null })
        .expect(200);
      await operation('get', reports, supervisor.cookie).expect(404);
    });

    it('lets HR create and update employees and protects the directory', async () => {
      const hr = await createStaff('hr_officer');
      const input = {
        employeeCode: 'employee-01',
        fullName: 'Test Employee',
        workEmail: null,
        department: 'Operations',
        jobTitle: 'Coordinator',
        hiredOn: day,
        status: 'active',
      };
      const { body: employee } = await operation(
        'post',
        '/employees',
        hr.cookie,
      )
        .send(input)
        .expect(201);
      await operation('get', '/employees', managerCookie).expect(403);
      await operation('post', '/employees', hr.cookie).send(input).expect(409);
      const { body: second } = await operation('post', '/employees', hr.cookie)
        .send({ ...input, employeeCode: 'employee-02' })
        .expect(201);
      await operation('patch', `/employees/${second.id}`, hr.cookie)
        .send(input)
        .expect(409);
      await operation('patch', `/employees/${employee.id}`, hr.cookie)
        .send({ ...input, status: 'on_leave' })
        .expect(200);
      const listed = await operation(
        'get',
        '/employees?q=operations&status=on_leave',
        hr.cookie,
      ).expect(200);
      expect(listed.body.items).toEqual([
        expect.objectContaining({
          id: employee.id,
          employeeCode: 'EMPLOYEE-01',
        }),
      ]);
      await operation('get', '/employees?status=inactive', hr.cookie).expect(
        200,
      );
    });

    it('limits reports to authorized modules and applies inclusive business dates', async () => {
      const reportDay = '2026-02-15';
      const { body: payment } = await operation(
        'post',
        '/payments',
        admin.cookie,
      )
        .send({
          reference: 'REPORT-PAYMENT',
          payer: 'Report payer',
          amountNgn: '650000.47',
          method: 'cash',
          paidOn: reportDay,
        })
        .expect(201);
      await operation('patch', `/payments/${payment.id}/review`, admin.cookie)
        .send({ status: 'verified' })
        .expect(200);
      const { body: project } = await operation(
        'post',
        '/projects',
        admin.cookie,
      )
        .send({
          name: 'Report project',
          location: 'Lagos',
          status: 'in_progress',
          supervisorId: null,
        })
        .expect(201);
      await operation(
        'post',
        `/projects/${project.id}/site-reports`,
        admin.cookie,
      )
        .send({
          reportOn: reportDay,
          percentComplete: 25,
          notes: 'Report fixture',
        })
        .expect(201);
      await operation('post', '/employees', admin.cookie)
        .send({
          employeeCode: 'REPORT-HIRE',
          fullName: 'Report employee',
          workEmail: null,
          department: 'Reporting',
          jobTitle: 'Coordinator',
          hiredOn: reportDay,
          status: 'active',
        })
        .expect(201);
      const path = `/reports?from=${reportDay}&to=${reportDay}`;
      await operation('get', path, agentCookie).expect(403);
      const sales = await operation('get', path, managerCookie).expect(200);
      expect(sales.body).toMatchObject({
        crm: expect.any(Array),
        finance: null,
        construction: null,
        workforce: null,
      });
      const all = await operation('get', path, admin.cookie).expect(200);
      expect(all.body).toMatchObject({
        finance: [{ status: 'verified', total: 1, amountNgn: '650000.47' }],
        construction: { siteReports: 1 },
        workforce: { hired: 1 },
      });
      await operation(
        'get',
        `/reports?from=${reportDay}&to=2026-02-14`,
        admin.cookie,
      ).expect(400);
    });

    it('delegates staff administration to Better Auth and suspends existing access', async () => {
      const email = 'new-staff@example.test';
      await operation('get', '/staff', managerCookie).expect(403);
      const { body: employee } = await operation('post', '/staff', admin.cookie)
        .send({ name: 'New Staff', email, password, roles: ['viewer'] })
        .expect(201);
      const cookie = await signIn(email);
      await operation('get', '/employees', cookie).expect(403);
      const staffPath = `/staff/${employee.id}`;
      await operation('patch', staffPath, admin.cookie)
        .send({ action: 'roles', roles: ['hr_officer'] })
        .expect(204);
      await operation('get', '/employees', cookie).expect(200);
      await operation('patch', `/staff/${admin.id}`, admin.cookie)
        .send({ action: 'suspend' })
        .expect(403);
      await operation('patch', staffPath, admin.cookie)
        .send({ action: 'suspend' })
        .expect(204);
      await operation('get', '/employees', cookie).expect(401);
      const list = await operation(
        'get',
        `/staff?q=${encodeURIComponent(email)}`,
        admin.cookie,
      ).expect(200);
      expect(list.body.items).toEqual([
        expect.objectContaining({ id: employee.id, suspended: true }),
      ]);
      await operation('patch', staffPath, admin.cookie)
        .send({ action: 'restore' })
        .expect(204);
      await operation('get', '/employees', await signIn(email)).expect(200);
    });
  });

  async function createLead(cookie: string, phone: string) {
    const response = await request(app.getHttpServer())
      .post('/leads')
      .set('Cookie', cookie)
      .set('Origin', webOrigin)
      .send({ contact: { fullName: 'CRM test contact', phone } })
      .expect(201);
    return response.body.lead.id as string;
  }

  function sendWhatsApp(
    id: string,
    from: string | undefined,
    type = 'text',
    when = 1_750_000_000,
    options: {
      phoneNumberId?: string;
      wabaId?: string;
      bsuid?: string;
      parentBsuid?: string;
      contacts?: Array<{
        wa_id?: string;
        user_id?: string;
        parent_user_id?: string;
        profile: { name: string; username?: string };
      }>;
    } = {},
  ) {
    const body = JSON.stringify({
      object: 'whatsapp_business_account',
      entry: [
        {
          id: options.wabaId ?? wabaId,
          changes: [
            {
              field: 'messages',
              value: {
                metadata: {
                  phone_number_id: options.phoneNumberId ?? phoneNumberId,
                },
                contacts: options.contacts,
                messages: [
                  {
                    from,
                    from_user_id: options.bsuid,
                    from_parent_user_id: options.parentBsuid,
                    id,
                    timestamp: String(when),
                    type,
                    ...(type === 'text'
                      ? { text: { body: 'Property enquiry' } }
                      : {}),
                  },
                ],
              },
            },
          ],
        },
      ],
    });
    const signature = createHmac('sha256', appSecret)
      .update(body)
      .digest('hex');
    return request(app.getHttpServer())
      .post('/webhooks/whatsapp')
      .set('Content-Type', 'application/json')
      .set('x-hub-signature-256', `sha256=${signature}`)
      .send(body);
  }

  function review(id: string, decision: object, cookie = managerCookie) {
    return request(app.getHttpServer())
      .post(`/whatsapp-review/${id}`)
      .set('Cookie', cookie)
      .set('Origin', webOrigin)
      .send(decision);
  }

  it('serves public health and protects staff data', async () => {
    await request(app.getHttpServer()).get('/health').expect(200);
    await request(app.getHttpServer()).get('/health/db').expect(200);
    await request(app.getHttpServer()).get('/staff/me').expect(401);
    await request(app.getHttpServer())
      .get('/whatsapp-review')
      .set('Cookie', agentCookie)
      .expect(403);
  });

  it('restricts lead records to authorized staff', async () => {
    const managerLead = await createLead(managerCookie, '+12025550101');
    const agentLead = await createLead(agentCookie, '+12025550102');
    await request(app.getHttpServer())
      .get(`/leads/${managerLead}`)
      .set('Cookie', agentCookie)
      .expect(404);
    await request(app.getHttpServer())
      .get(`/leads/${agentLead}`)
      .set('Cookie', managerCookie)
      .expect(200);
    const result = await request(app.getHttpServer())
      .get('/leads')
      .set('Cookie', agentCookie)
      .expect(200);
    expect(
      result.body.items.map((item: { lead: { id: string } }) => item.lead.id),
    ).toEqual([agentLead]);
  });

  it('verifies webhook signatures, deduplicates delivery, and links concurrent messages once', async () => {
    await sendWhatsApp('invalid-signature', '12025550103')
      .set('x-hub-signature-256', `sha256=${'0'.repeat(64)}`)
      .expect(403);
    await Promise.all([
      sendWhatsApp('first', '12025550103', 'text', 1_750_000_010).expect(200, {
        accepted: 1,
        duplicates: 0,
      }),
      sendWhatsApp('second', '12025550103').expect(200, {
        accepted: 1,
        duplicates: 0,
      }),
    ]);
    await sendWhatsApp('first', '12025550103').expect(200, {
      accepted: 0,
      duplicates: 1,
    });
    const thread = await testDb.db
      .select()
      .from(conversations)
      .where(eq(conversations.senderIdentityKey, '+12025550103'));
    expect(thread).toHaveLength(1);
    const messages = await testDb.db
      .select()
      .from(inbound)
      .where(eq(inbound.conversationId, thread[0].id));
    expect(messages.map(({ providerMessageId }) => providerMessageId)).toEqual(
      expect.arrayContaining(['first', 'second']),
    );
    expect(messages).toHaveLength(2);

    await Promise.all([
      processor.processPendingMessages(),
      processor.processPendingMessages(),
    ]);
    await processor.processPendingMessages();

    const leads = await testDb.db
      .select({ lead: crmLeads })
      .from(crmLeads)
      .innerJoin(crmContacts, eq(crmContacts.id, crmLeads.contactId))
      .where(eq(crmContacts.phoneE164, '+12025550103'));
    expect(leads).toHaveLength(1);
    const [entry] = leads;
    const [updatedThread] = await testDb.db
      .select()
      .from(conversations)
      .where(eq(conversations.id, thread[0].id));
    expect(updatedThread.contactId).toBe(entry.lead.contactId);
    expect(entry.lead.assignedTo).toBeNull();
    expect(entry.lead.lastContactedAt?.getTime()).toBe(1_750_000_010_000);
    const activities = await testDb.db
      .select()
      .from(crmLeadActivities)
      .where(eq(crmLeadActivities.leadId, entry.lead.id));
    expect(
      activities.filter(({ type }) => type === 'whatsapp_message'),
    ).toHaveLength(2);
    const result = await request(app.getHttpServer())
      .get('/leads?assignment=unassigned')
      .set('Cookie', managerCookie)
      .expect(200);
    expect(
      result.body.items.map((item: { lead: { id: string } }) => item.lead.id),
    ).toContain(entry.lead.id);
  });

  it('lets reviewers retry, link, or dismiss messages and blocks duplicate resolutions', async () => {
    const verifiedLead = await createLead(managerCookie, '+12025550104');
    const otherLead = await createLead(managerCookie, '+12025550105');
    await sendWhatsApp('manual-link', '12025550104', 'location').expect(200);
    await sendWhatsApp('dismiss', '12025550104', 'location').expect(200);
    await sendWhatsApp('retry', '12025550104', 'location').expect(200);
    await processor.processPendingMessages();

    const result = await request(app.getHttpServer())
      .get('/whatsapp-review')
      .set('Cookie', managerCookie)
      .expect(200);
    expect(result.body.total).toBe(3);
    expect(result.body.items[0]).toMatchObject({
      senderPhone: '+12025550104',
      canRetry: true,
    });
    const rows = await testDb.db
      .select()
      .from(inbound)
      .where(eq(inbound.processingStatus, 'needs_review'));
    const byProviderId = new Map(
      rows.map((row) => [row.providerMessageId, row.id]),
    );
    const linkId = byProviderId.get('manual-link')!;
    const dismissId = byProviderId.get('dismiss')!;
    const retryId = byProviderId.get('retry')!;

    await review(
      linkId,
      { action: 'link', leadId: verifiedLead },
      agentCookie,
    ).expect(403);
    await review(linkId, { action: 'link', leadId: otherLead }).expect(409);
    await review(linkId, { action: 'link', leadId: verifiedLead }).expect(204);
    await review(linkId, { action: 'link', leadId: verifiedLead }).expect(409);
    await review(dismissId, { action: 'dismiss' }).expect(204);
    await review(retryId, { action: 'retry' }).expect(204);

    const [requeued] = await testDb.db
      .select()
      .from(inbound)
      .where(eq(inbound.id, retryId));
    expect(requeued).toMatchObject({
      processingStatus: 'pending',
      attemptCount: 0,
      reviewedBy: managerId,
    });
    const [dismissed] = await testDb.db
      .select()
      .from(inbound)
      .where(eq(inbound.id, dismissId));
    expect(dismissed).toMatchObject({
      processingStatus: 'dismissed',
      reviewedBy: managerId,
    });
    const [linked] = await testDb.db
      .select()
      .from(inbound)
      .where(eq(inbound.id, linkId));
    expect(linked).toMatchObject({
      processingStatus: 'processed',
      leadId: verifiedLead,
      reviewedBy: managerId,
    });
  });

  it('backs off after processing failures and sends exhausted messages to review', async () => {
    await sendWhatsApp('temporary-failure', '12025550106').expect(200);
    await testDb.db.execute(sql`
      CREATE FUNCTION test_fail_activity() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        RAISE EXCEPTION 'Test-only activity failure';
      END;
      $$;
      CREATE TRIGGER test_fail_activity BEFORE INSERT ON crm_lead_activities
      FOR EACH ROW EXECUTE FUNCTION test_fail_activity();
    `);
    try {
      const message = eq(inbound.providerMessageId, 'temporary-failure');
      for (let attempt = 1; attempt <= 5; attempt++) {
        const started = Date.now();
        await processor.processPendingMessages();
        const [item] = await testDb.db.select().from(inbound).where(message);
        expect(item.attemptCount).toBe(attempt);
        expect(item.nextAttemptAt.getTime()).toBeGreaterThan(started);
        expect(item.processingStatus).toBe(
          attempt === 5 ? 'needs_review' : 'pending',
        );
        if (attempt < 5) {
          await testDb.db
            .update(inbound)
            .set({ nextAttemptAt: new Date(0) })
            .where(message);
        } else {
          expect(item.reviewReason).toBe('processing_failed');
        }
      }
      const contacts = await testDb.db
        .select()
        .from(crmContacts)
        .where(eq(crmContacts.phoneE164, '+12025550106'));
      expect(contacts).toHaveLength(0);
    } finally {
      await testDb.db.execute(
        sql`DROP TRIGGER test_fail_activity ON crm_lead_activities`,
      );
      await testDb.db.execute(sql`DROP FUNCTION test_fail_activity()`);
    }
  });

  describe('WhatsApp conversations', () => {
    it('creates a thread for a new sender and keeps newer timestamps and names', async () => {
      const sender = '12025550140';
      const latest = 1_750_000_600;
      await sendWhatsApp('thread-newer', sender, 'text', latest, {
        contacts: [{ wa_id: sender, profile: { name: 'New profile' } }],
      }).expect(200, { accepted: 1, duplicates: 0 });
      const [first] = await testDb.db
        .select()
        .from(inbound)
        .where(eq(inbound.providerMessageId, 'thread-newer'));
      expect(first.conversationId).toBeTruthy();

      await sendWhatsApp('thread-older', `+${sender}`, 'text', latest - 60, {
        contacts: [{ wa_id: sender, profile: { name: 'Older profile' } }],
      }).expect(200, { accepted: 1, duplicates: 0 });
      const [older] = await testDb.db
        .select()
        .from(inbound)
        .where(eq(inbound.providerMessageId, 'thread-older'));
      expect(older.conversationId).toBe(first.conversationId);
      const [conversation] = await testDb.db
        .select()
        .from(conversations)
        .where(eq(conversations.id, first.conversationId!));
      expect(conversation).toMatchObject({
        lastMessageAt: new Date(latest * 1000),
        senderName: 'New profile',
      });
    });

    it('takes deliveries only for the allowlisted account and number and separates receiving numbers', async () => {
      const sender = '12025550141';
      const secondNumber = '87654322';
      await sendWhatsApp('out-of-scope-waba', sender, 'text', undefined, {
        wabaId: '11122233',
      }).expect(200, { accepted: 0, duplicates: 0 });
      await sendWhatsApp('second-number', sender, 'text', undefined, {
        phoneNumberId: secondNumber,
      }).expect(200, { accepted: 0, duplicates: 0 });
      await sendWhatsApp('first-number', sender).expect(200, {
        accepted: 1,
        duplicates: 0,
      });

      const config = app.get(ConfigService);
      try {
        config.set('WHATSAPP_PHONE_NUMBER_ID', secondNumber);
        await sendWhatsApp('second-number', sender, 'text', undefined, {
          phoneNumberId: secondNumber,
        }).expect(200, { accepted: 1, duplicates: 0 });
      } finally {
        config.set('WHATSAPP_PHONE_NUMBER_ID', phoneNumberId);
      }

      const rows = await testDb.db
        .select()
        .from(conversations)
        .where(eq(conversations.senderIdentityKey, `+${sender}`));
      expect(rows.map((row) => row.phoneNumberId)).toEqual(
        expect.arrayContaining([phoneNumberId, secondNumber]),
      );
      expect(rows).toHaveLength(2);
    });

    it('retains prior CRM lead associations and lets a reviewed thread span several leads', async () => {
      const sender = '12025550142';
      const firstLead = await createLead(managerCookie, `+${sender}`);
      await sendWhatsApp('returning-prospect', sender).expect(200);
      await processor.processPendingMessages();
      const [returning] = await testDb.db
        .select()
        .from(inbound)
        .where(eq(inbound.providerMessageId, 'returning-prospect'));
      expect(returning).toMatchObject({
        leadId: firstLead,
        processingStatus: 'processed',
      });

      const secondLead = await createLead(managerCookie, `+${sender}`);
      await sendWhatsApp('ambiguous-prospect', sender).expect(200);
      await processor.processPendingMessages();
      const [ambiguous] = await testDb.db
        .select()
        .from(inbound)
        .where(eq(inbound.providerMessageId, 'ambiguous-prospect'));
      expect(ambiguous).toMatchObject({
        conversationId: returning.conversationId,
        leadId: null,
        processingStatus: 'needs_review',
        reviewReason: 'ambiguous_active_lead',
      });
      const queue = await request(app.getHttpServer())
        .get('/whatsapp-review')
        .set('Cookie', managerCookie)
        .expect(200);
      expect(queue.body.items).toContainEqual(
        expect.objectContaining({ id: ambiguous.id }),
      );
      await review(ambiguous.id, { action: 'link', leadId: secondLead }).expect(
        204,
      );

      const messages = await testDb.db
        .select()
        .from(inbound)
        .where(eq(inbound.conversationId, returning.conversationId!));
      expect(messages.map(({ leadId }) => leadId)).toEqual(
        expect.arrayContaining([firstLead, secondLead]),
      );
    });

    it('preserves BSUID and username data and isolates unverified identities for review', async () => {
      const sender = '12025550143';
      const bsuid = 'US.Alpha42';
      const parentBsuid = 'US.ENT.Parent42';
      const contacts = [
        {
          user_id: 'US.Other42',
          profile: { name: 'Other person', username: 'wrong_user' },
        },
        {
          user_id: bsuid,
          parent_user_id: parentBsuid,
          profile: { name: 'Same name', username: 'correct_user' },
        },
      ];
      await sendWhatsApp('bsuid-only', undefined, 'text', undefined, {
        bsuid,
        parentBsuid,
        contacts,
      }).expect(200);
      await sendWhatsApp('bsuid-returning', undefined, 'text', undefined, {
        bsuid,
      }).expect(200);
      await sendWhatsApp('phone-with-bsuid', sender, 'text', undefined, {
        bsuid,
      }).expect(200);
      await sendWhatsApp('identity-missing', undefined, 'text', undefined, {
        contacts,
      }).expect(200);
      await sendWhatsApp('identity-opaque', undefined, 'text', undefined, {
        bsuid: sender,
        contacts,
      }).expect(200);

      const rows = await testDb.db
        .select()
        .from(inbound)
        .where(
          inArray(inbound.providerMessageId, [
            'bsuid-only',
            'bsuid-returning',
            'phone-with-bsuid',
            'identity-missing',
            'identity-opaque',
          ]),
        );
      const byId = new Map(rows.map((row) => [row.providerMessageId, row]));
      const identified = byId.get('bsuid-only')!;
      expect(identified).toMatchObject({
        senderIdentityType: 'bsuid',
        senderIdentityKey: bsuid,
        senderBsuid: bsuid,
        senderParentBsuid: parentBsuid,
        senderUsername: 'correct_user',
        senderName: 'Same name',
        processingStatus: 'needs_review',
        leadId: null,
      });
      expect(byId.get('bsuid-returning')?.conversationId).toBe(
        identified.conversationId,
      );
      expect(byId.get('phone-with-bsuid')?.conversationId).not.toBe(
        identified.conversationId,
      );
      const missing = byId.get('identity-missing')!;
      const opaque = byId.get('identity-opaque')!;
      expect(missing).toMatchObject({
        senderIdentityType: 'unresolved',
        processingStatus: 'needs_review',
        senderName: null,
      });
      expect(opaque).toMatchObject({
        senderIdentityType: 'unresolved',
        senderBsuid: sender,
        processingStatus: 'needs_review',
        leadId: null,
      });
      expect(
        new Set([
          identified.conversationId,
          missing.conversationId,
          opaque.conversationId,
        ]),
      ).toHaveProperty('size', 3);

      const queue = await request(app.getHttpServer())
        .get('/whatsapp-review')
        .set('Cookie', managerCookie)
        .expect(200);
      expect(queue.body.items).toContainEqual(
        expect.objectContaining({ id: opaque.id, senderPhone: null }),
      );
    });

    it('backfills legacy rows repeatably while preserving lead history and staff-specific read receipts', async () => {
      const sender = '12025550144';
      const leadId = await createLead(managerCookie, `+${sender}`);
      const base = {
        wabaId,
        phoneNumberId,
        senderId: sender,
        messageType: 'text',
      };
      const timestamp = new Date(1_750_000_700_000);
      await testDb.db.insert(inbound).values([
        {
          ...base,
          providerMessageId: 'history-first',
          providerTimestamp: new Date(timestamp.getTime() - 2000),
          processingStatus: 'processed',
          leadId,
        },
        {
          ...base,
          providerMessageId: 'history-second',
          providerTimestamp: timestamp,
          processingStatus: 'processed',
          leadId,
        },
        {
          ...base,
          providerMessageId: 'history-opaque-first',
          providerTimestamp: timestamp,
          senderId: 'opaque-legacy',
          processingStatus: 'pending',
        },
        {
          ...base,
          providerMessageId: 'history-opaque-second',
          providerTimestamp: timestamp,
          senderId: 'opaque-legacy',
          processingStatus: 'dismissed',
        },
      ]);
      const [{ total: leadCount }] = await testDb.db
        .select({ total: count() })
        .from(crmLeads);
      const [{ total: activityCount }] = await testDb.db
        .select({ total: count() })
        .from(crmLeadActivities);

      const service = app.get(WhatsAppConversationService);
      expect(await service.backfill(testDb.db)).toMatchObject({
        processed: 4,
        unresolved: 2,
      });
      const [{ total: conversationCount }] = await testDb.db
        .select({ total: count() })
        .from(conversations);
      const [{ total: inboundCount }] = await testDb.db
        .select({ total: count() })
        .from(inbound);
      const { stdout } = await promisify(execFile)(
        process.execPath,
        ['dist/whatsapp/whatsapp-backfill.cli.js'],
        {
          env: { ...process.env, DATABASE_URL_DIRECT: testDatabaseUrl },
        },
      );
      expect(JSON.parse(stdout)).toEqual({
        processed: 0,
        skipped: inboundCount,
        unresolved: 0,
      });
      expect(await testDb.db.select({ total: count() }).from(crmLeads)).toEqual(
        [{ total: leadCount }],
      );
      expect(
        await testDb.db.select({ total: count() }).from(crmLeadActivities),
      ).toEqual([{ total: activityCount }]);
      expect(
        await testDb.db.select({ total: count() }).from(conversations),
      ).toEqual([{ total: conversationCount }]);

      const history = await testDb.db
        .select()
        .from(inbound)
        .where(
          inArray(inbound.providerMessageId, [
            'history-first',
            'history-second',
            'history-opaque-first',
            'history-opaque-second',
          ]),
        );
      const byId = new Map(history.map((row) => [row.providerMessageId, row]));
      const first = byId.get('history-first')!;
      const second = byId.get('history-second')!;
      expect(second).toMatchObject({
        conversationId: first.conversationId,
        leadId,
        processingStatus: 'processed',
        providerTimestamp: timestamp,
      });
      const [conversation] = await testDb.db
        .select()
        .from(conversations)
        .where(eq(conversations.id, first.conversationId!));
      const [lead] = await testDb.db
        .select()
        .from(crmLeads)
        .where(eq(crmLeads.id, leadId));
      expect(conversation).toMatchObject({
        lastMessageAt: timestamp,
        contactId: lead.contactId,
      });
      expect(byId.get('history-opaque-first')).toMatchObject({
        senderIdentityType: 'unresolved',
        processingStatus: 'needs_review',
      });
      expect(byId.get('history-opaque-second')).toMatchObject({
        senderIdentityType: 'unresolved',
        processingStatus: 'dismissed',
      });
      expect(byId.get('history-opaque-first')?.conversationId).not.toBe(
        byId.get('history-opaque-second')?.conversationId,
      );

      const inserted = await testDb.db
        .insert(reads)
        .values([
          { inboundMessageId: first.id, staffUserId: managerId },
          { inboundMessageId: first.id, staffUserId: managerId },
          { inboundMessageId: first.id, staffUserId: agentId },
        ])
        .onConflictDoNothing()
        .returning();
      expect(inserted).toHaveLength(2);
    });
  });
});
