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
const verificationToken = randomBytes(24).toString('hex');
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
    vi.stubEnv('WHATSAPP_WEBHOOK_VERIFY_TOKEN', verificationToken);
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
    suffix = '',
  ) {
    const email = `${role}${suffix}@example.test`;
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
      content?: string;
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
                      ? {
                          text: { body: options.content ?? 'Property enquiry' },
                        }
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

  it('keeps the original public WhatsApp challenge verification', async () => {
    const challenge = {
      'hub.mode': 'subscribe',
      'hub.verify_token': verificationToken,
      'hub.challenge': 'test-challenge',
    };
    await request(app.getHttpServer())
      .get('/webhooks/whatsapp')
      .query(challenge)
      .expect(200, 'test-challenge');
    await request(app.getHttpServer())
      .get('/webhooks/whatsapp')
      .query({ ...challenge, 'hub.verify_token': 'wrong-token' })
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
          timeout: 12_000,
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
    }, 20_000);
  });

  describe('WhatsApp inbox APIs', () => {
    let secondAgent: { id: string; cookie: string };
    let financeCookie: string;
    let leadA: string;
    let leadB: string;
    let privateLead: string;
    let messageA: string;
    let secondMessageA: string;
    let messageB: string;
    let privateMessageId: string;
    let thread: string;
    let privateThread: string;

    function inbox(
      method: 'get' | 'post' | 'patch',
      path: string,
      cookie = agentCookie,
    ) {
      return request(app.getHttpServer())
        [method](`/whatsapp${path}`)
        .set('Cookie', cookie)
        .set('Origin', webOrigin);
    }

    function assign(id: string, assignedTo: string) {
      return request(app.getHttpServer())
        .patch(`/leads/${id}/assign`)
        .set('Cookie', managerCookie)
        .set('Origin', webOrigin)
        .send({ assignedTo })
        .expect(200);
    }

    it('syncs signed webhook bursts and checks cached message scope after assignment changes', async () => {
      const number = '12025550159';
      await sendWhatsApp('sync-initial', number, 'text', 1_750_000_500, {
        content: 'Original sync enquiry',
      }).expect(200);
      await processor.processPendingMessages();
      const [original] = await testDb.db
        .select()
        .from(inbound)
        .where(eq(inbound.providerMessageId, 'sync-initial'));
      expect(original).toMatchObject({ processingStatus: 'processed' });
      expect(original.leadId).toBeTruthy();
      const path = `/conversations/${original.conversationId}`;
      await inbox('get', path).expect(404);
      const initial = await inbox(
        'get',
        `${path}/messages`,
        managerCookie,
      ).expect(200);
      expect(initial.body.items.map(({ id }: { id: string }) => id)).toEqual([
        original.id,
      ]);
      expect(initial.body.syncCursor).toBeTruthy();
      const baseline = await inbox(
        'get',
        '/conversations/unread-count',
        managerCookie,
      )
        .query({ notifications: 'true' })
        .expect(200);
      expect(baseline.body.notifications.items).toEqual([]);

      await Promise.all([
        sendWhatsApp('sync-delayed', number, 'text', 1_750_000_400, {
          content: 'Delayed sync enquiry',
        }).expect(200),
        sendWhatsApp('sync-recent', number, 'text', 1_750_000_600, {
          content: 'Recent sync enquiry',
        }).expect(200),
      ]);
      await processor.processPendingMessages();
      const feed = `${path}/messages/sync`;
      const first = await inbox('get', feed, managerCookie)
        .query({
          cursor: initial.body.syncCursor,
          limit: 1,
          known: original.id,
        })
        .expect(200);
      expect(first.body.hasMore).toBe(true);
      expect(first.body.known).toEqual([
        expect.objectContaining({ id: original.id, readAt: null }),
      ]);
      const second = await inbox('get', feed, managerCookie)
        .query({ cursor: first.body.cursor, limit: 1 })
        .expect(200);
      expect(second.body.hasMore).toBe(false);
      expect(
        [...first.body.items, ...second.body.items]
          .map(({ content }) => content)
          .sort((a, b) => a.localeCompare(b)),
      ).toEqual(['Delayed sync enquiry', 'Recent sync enquiry']);
      expect(
        (
          await inbox('get', feed, managerCookie)
            .query({ cursor: second.body.cursor })
            .expect(200)
        ).body.items,
      ).toEqual([]);

      const unread = await inbox(
        'get',
        '/conversations/unread-count',
        managerCookie,
      )
        .query({
          notifications: 'true',
          since: baseline.body.notifications.asOf,
        })
        .expect(200);
      expect(unread.body.notifications.items.map(({ id }) => id)).toEqual(
        expect.arrayContaining([
          first.body.items[0].id,
          second.body.items[0].id,
        ]),
      );
      expect(unread.body.notifications.items[0]).toEqual({
        id: expect.any(String),
        conversationId: expect.any(String),
        receivedAt: expect.any(String),
      });
      await inbox('patch', `${path}/read`, managerCookie)
        .send({ messageIds: [original.id] })
        .expect(200);
      await inbox('post', `${path}/notes`, managerCookie)
        .send({ leadId: original.leadId, content: 'Sync test note' })
        .expect(201);
      await assign(original.leadId!, agentId);
      const granted = await inbox('get', `${path}/messages`).expect(200);
      expect(granted.body.items.map(({ content }) => content)).toEqual([
        'Delayed sync enquiry',
        'Original sync enquiry',
        'Recent sync enquiry',
      ]);
      expect(granted.body.items.every(({ read }) => !read)).toBe(true);
      const notes = await inbox('get', `${path}/notes`).expect(200);
      expect(notes.body.items).toEqual([
        expect.objectContaining({ content: 'Sync test note' }),
      ]);

      const otherLead = await createLead(managerCookie, `+${number}`);
      await assign(otherLead, agentId);
      const other = await seedMessage(
        'sync-other-lead',
        number,
        otherLead,
        'Still authorized',
        '2026-02-01T00:00:00.000000Z',
      );
      await assign(original.leadId!, secondAgent.id);
      const revoked = await inbox('get', feed)
        .query({
          cursor: granted.body.syncCursor,
          known: `${original.id},${other.id}`,
        })
        .expect(200);
      expect(revoked.body.known.map(({ id }) => id)).toEqual([other.id]);
      expect(revoked.body.items.map(({ content }) => content)).toEqual([
        'Still authorized',
      ]);
      expect(
        (await inbox('get', `${path}/notes`).expect(200)).body.items,
      ).toEqual([]);
      await assign(otherLead, secondAgent.id);
      await inbox('get', feed).query({ known: original.id }).expect(404);
      await inbox('get', feed, financeCookie).expect(403);
    });

    async function seedMessage(
      providerId: string,
      phone: string,
      leadId: string,
      content: string,
      receivedAt: string,
      providerTimestamp?: number,
    ) {
      await sendWhatsApp(providerId, phone, 'text', providerTimestamp, {
        content,
      }).expect(200);
      const [row] = await testDb.db
        .update(inbound)
        .set({
          leadId,
          processingStatus: 'processed',
          receivedAt: sql`${receivedAt}::timestamptz`,
        })
        .where(eq(inbound.providerMessageId, providerId))
        .returning();
      return row;
    }

    beforeAll(async () => {
      secondAgent = await createStaff('sales_executive', '-inbox');
      financeCookie = (await createStaff('finance_officer', '-inbox')).cookie;
      leadA = await createLead(managerCookie, '+12025550150');
      leadB = await createLead(managerCookie, '+12025550150');
      privateLead = await createLead(managerCookie, '+12025550151');
      await assign(leadA, agentId);
      await assign(leadB, secondAgent.id);
      await assign(privateLead, secondAgent.id);
      await request(app.getHttpServer())
        .patch(`/leads/${leadB}/status`)
        .set('Cookie', managerCookie)
        .set('Origin', webOrigin)
        .send({ status: 'qualified' })
        .expect(200);

      const a = await seedMessage(
        'inbox-a',
        '12025550150',
        leadA,
        'Alpha visible first',
        '2026-01-01T00:00:00.123451Z',
      );
      const secondA = await seedMessage(
        'inbox-second-a',
        '12025550150',
        leadA,
        'Alpha visible newest',
        '2026-01-01T00:00:00.123452Z',
      );
      const b = await seedMessage(
        'inbox-b',
        '12025550150',
        leadB,
        'Restricted Bravo text',
        '2026-01-01T00:00:00.123453Z',
        1_750_000_060,
      );
      const privateMessage = await seedMessage(
        'inbox-private',
        '12025550151',
        privateLead,
        'Private thread',
        '2026-01-01T00:00:00.123454Z',
      );
      thread = a.conversationId!;
      privateThread = privateMessage.conversationId!;
      privateMessageId = privateMessage.id;
      messageA = a.id;
      secondMessageA = secondA.id;
      messageB = b.id;
    }, 25_000);

    it('uses authorized previews, metadata, search, filters and bounded list pagination', async () => {
      await request(app.getHttpServer())
        .get('/whatsapp/conversations')
        .expect(401);
      await inbox('get', '/conversations/unread-count', financeCookie).expect(
        403,
      );
      await inbox('get', '/conversations?assignedTo=' + secondAgent.id).expect(
        403,
      );
      await inbox('get', '/conversations?unassigned=true').expect(403);
      await inbox('get', '/conversations?needsReview=true').expect(403);
      await inbox('get', '/conversations?limit=101').expect(400);
      const first = await inbox(
        'get',
        '/conversations?q=Alpha&assignedToMe=true&unreadOnly=true',
      )
        .expect(200)
        .expect('Cache-Control', 'private, no-store');
      expect(first.body).toMatchObject({
        total: 1,
        page: 1,
        limit: 20,
        items: [
          {
            id: thread,
            unreadCount: 2,
            latestMessagePreview: 'Alpha visible newest',
            verifiedPhone: '+12025550150',
            latestMessageAt: new Date(1_750_000_000_000).toISOString(),
            leads: [
              expect.objectContaining({
                id: leadA,
                assignedTo: expect.objectContaining({ id: agentId }),
              }),
            ],
          },
        ],
      });
      expect(first.body.items[0]).not.toHaveProperty('needsReview');
      expect(
        (await inbox('get', '/conversations?q=Bravo').expect(200)).body.total,
      ).toBe(0);
      const manager = await inbox(
        'get',
        `/conversations?leadStatus=qualified&assignedTo=${secondAgent.id}`,
        managerCookie,
      ).expect(200);
      expect(manager.body.items).toContainEqual(
        expect.objectContaining({
          id: thread,
          latestMessagePreview: 'Restricted Bravo text',
          unreadCount: 3,
          latestMessageAt: new Date(1_750_000_060_000).toISOString(),
        }),
      );
      const pageOne = await inbox(
        'get',
        '/conversations?limit=1&page=1',
        secondAgent.cookie,
      ).expect(200);
      const pageTwo = await inbox(
        'get',
        '/conversations?limit=1&page=2',
        secondAgent.cookie,
      ).expect(200);
      expect(pageOne.body.items[0].id).not.toBe(pageTwo.body.items[0].id);
    });

    it('uses identical scope for details and chronological cursors without losing microseconds', async () => {
      const detail = await inbox('get', `/conversations/${thread}`).expect(200);
      expect(detail.body).toMatchObject({
        id: thread,
        contact: { verifiedPhone: '+12025550150' },
        unreadCount: 2,
      });
      expect(detail.body.leads.map((lead: { id: string }) => lead.id)).toEqual([
        leadA,
      ]);
      await inbox('get', `/conversations/${privateThread}`).expect(404);
      await inbox('get', `/conversations/${privateThread}/messages`).expect(
        404,
      );
      await inbox('get', '/conversations/not-a-uuid').expect(400);
      const first = await inbox(
        'get',
        `/conversations/${thread}/messages?limit=1`,
      ).expect(200);
      expect(
        first.body.items.map((message: { id: string }) => message.id),
      ).toEqual([secondMessageA]);
      expect(first.body.items[0]).not.toHaveProperty('providerMessageId');
      expect(first.body.items[0]).not.toHaveProperty('processingStatus');
      const next = await inbox(
        'get',
        `/conversations/${thread}/messages?limit=1`,
      )
        .query({ cursor: first.body.nextCursor })
        .expect(200);
      expect(
        next.body.items.map((message: { id: string }) => message.id),
      ).toEqual([messageA]);
      expect(next.body.nextCursor).toBeNull();
      const both = await inbox(
        'get',
        `/conversations/${thread}/messages`,
      ).expect(200);
      expect(
        both.body.items.map((message: { id: string }) => message.id),
      ).toEqual([messageA, secondMessageA]);
      const other = await inbox(
        'get',
        `/conversations/${thread}/messages`,
        secondAgent.cookie,
      ).expect(200);
      expect(
        other.body.items.map((message: { id: string }) => message.id),
      ).toEqual([messageB]);
      const management = await inbox(
        'get',
        `/conversations/${thread}/messages`,
        managerCookie,
      ).expect(200);
      expect(
        management.body.items.map((message: { id: string }) => message.id),
      ).toEqual([messageA, secondMessageA, messageB]);
      await inbox('get', `/conversations/${thread}/messages?cursor=bad`).expect(
        400,
      );
    });

    it('keeps receipts personal and rejects a mixed batch atomically', async () => {
      const path = `/conversations/${thread}`;
      const initial = await inbox('get', '/conversations/unread-count').expect(
        200,
      );
      expect(initial.body).not.toHaveProperty('reviewUnreadMessages');
      expect(initial.body).not.toHaveProperty('unassignedUnreadMessages');
      await inbox('patch', `${path}/read`)
        .send({ messageIds: [messageA, messageB] })
        .expect(404);
      await inbox('patch', `${path}/read`)
        .send({ messageIds: [messageA, privateMessageId] })
        .expect(404);
      expect(
        await testDb.db
          .select()
          .from(reads)
          .where(eq(reads.inboundMessageId, messageA)),
      ).toHaveLength(0);
      const read = await inbox('patch', `${path}/read`)
        .send({ messageIds: [messageA, messageA] })
        .expect(200);
      expect(read.body.unreadCount).toBe(1);
      expect(read.body.totals.unreadMessages).toBe(
        initial.body.unreadMessages - 1,
      );
      const management = await inbox(
        'get',
        `${path}/messages`,
        managerCookie,
      ).expect(200);
      expect(management.body.items).toContainEqual(
        expect.objectContaining({ id: messageA, read: false }),
      );
      const appended = await seedMessage(
        'inbox-appended',
        '12025550150',
        leadA,
        'Still unread',
        '2026-01-01T00:00:00.123455Z',
      );
      const repeated = await inbox('patch', `${path}/read`)
        .send({ messageIds: [messageA] })
        .expect(200);
      expect(repeated.body.unreadCount).toBe(2);
      const history = await inbox('get', `${path}/messages`).expect(200);
      expect(history.body.items).toContainEqual(
        expect.objectContaining({ id: appended.id, read: false }),
      );
      const receipts = await testDb.db
        .select()
        .from(reads)
        .where(eq(reads.inboundMessageId, messageA));
      expect(receipts).toEqual([
        expect.objectContaining({ staffUserId: agentId }),
      ]);
      await request(app.getHttpServer())
        .patch(`/whatsapp${path}/read`)
        .set('Cookie', agentCookie)
        .set('Origin', 'http://other.example.test')
        .send({ messageIds: [secondMessageA] })
        .expect(403);
    });

    it('writes internal notes with an author and hides notes for restricted leads', async () => {
      const notes = `/conversations/${thread}/notes`;
      await inbox('post', notes)
        .send({ leadId: leadA, content: '   ' })
        .expect(400);
      await inbox('post', notes)
        .send({ leadId: leadB, content: 'Wrong lead' })
        .expect(404);
      const network = vi.spyOn(globalThis, 'fetch');
      let noteId: string;
      try {
        const response = await inbox('post', notes)
          .send({ leadId: leadA, content: 'Internal Alpha note' })
          .expect(201);
        expect(response.body).toMatchObject({
          conversationId: thread,
          leadId: leadA,
          author: { id: agentId },
        });
        noteId = response.body.id;
        expect(network).not.toHaveBeenCalled();
      } finally {
        network.mockRestore();
      }
      const own = await inbox('get', notes).expect(200);
      expect(own.body.items).toEqual([
        expect.objectContaining({ id: noteId, content: 'Internal Alpha note' }),
      ]);
      expect(
        (await inbox('get', notes, secondAgent.cookie).expect(200)).body,
      ).toMatchObject({ items: [], total: 0 });
      expect(
        (await inbox('get', notes, managerCookie).expect(200)).body.total,
      ).toBe(1);
      const activity = await request(app.getHttpServer())
        .get(`/leads/${leadA}/activities`)
        .set('Cookie', agentCookie)
        .expect(200);
      expect(activity.body.items).toContainEqual(
        expect.objectContaining({
          activity: expect.objectContaining({ id: noteId, type: 'note' }),
        }),
      );
    });

    it('reapplies lead assignments on every request', async () => {
      const dashboardBefore = await request(app.getHttpServer())
        .get('/leads/dashboard')
        .set('Cookie', agentCookie)
        .expect(200);
      expect(dashboardBefore.body.scope).toBe('assigned');
      await assign(leadA, secondAgent.id);
      try {
        await inbox('get', `/conversations/${thread}`).expect(404);
        await inbox('get', `/conversations/${thread}/notes`).expect(404);
        const updated = await inbox(
          'get',
          `/conversations/${thread}`,
          secondAgent.cookie,
        ).expect(200);
        expect(
          updated.body.leads.map((lead: { id: string }) => lead.id),
        ).toEqual(expect.arrayContaining([leadA, leadB]));
        const dashboardAfter = await request(app.getHttpServer())
          .get('/leads/dashboard')
          .set('Cookie', agentCookie)
          .expect(200);
        expect(dashboardAfter.body.summary.total).toBe(
          dashboardBefore.body.summary.total - 1,
        );
        expect(dashboardAfter.body.summary.assigned).toBe(
          dashboardBefore.body.summary.assigned - 1,
        );
      } finally {
        await assign(leadA, agentId);
      }
    });

    it('limits review matches and resolves a verified link once with a private audit note', async () => {
      await sendWhatsApp('inbox-review-link', '12025550150', 'location').expect(
        200,
      );
      await processor.processPendingMessages();
      const [message] = await testDb.db
        .select()
        .from(inbound)
        .where(eq(inbound.providerMessageId, 'inbox-review-link'));
      const path = `/review/${message.id}`;
      await inbox('get', path).expect(403);
      await inbox('post', `${path}/resolve`)
        .send({ action: 'link', leadId: leadA, note: 'Denied' })
        .expect(403);
      const details = await inbox('get', path, managerCookie).expect(200);
      expect(details.body).toMatchObject({
        conversationId: thread,
        senderIdentityType: 'phone',
        verifiedPhone: '+12025550150',
        reviewReason: 'unsupported_or_empty_message',
        potentialLeads: expect.arrayContaining([
          expect.objectContaining({ id: leadA }),
          expect.objectContaining({ id: leadB }),
        ]),
      });
      expect(details.body.potentialLeads).toHaveLength(2);
      const queue = await inbox(
        'get',
        '/review?reason=unsupported_or_empty_message&limit=100',
        managerCookie,
      ).expect(200);
      expect(queue.body.items).toContainEqual(
        expect.objectContaining({ id: message.id }),
      );
      const reviews = await inbox(
        'get',
        '/conversations?needsReview=true&unassigned=true&limit=100',
        managerCookie,
      ).expect(200);
      expect(reviews.body.items).toContainEqual(
        expect.objectContaining({ id: thread, needsReview: true }),
      );
      const totals = await inbox(
        'get',
        '/conversations/unread-count',
        managerCookie,
      ).expect(200);
      expect(totals.body.reviewUnreadMessages).toBeGreaterThan(0);
      expect(totals.body.unassignedUnreadMessages).toBeGreaterThan(0);
      await inbox('post', `${path}/resolve`, managerCookie)
        .send({ action: 'link', leadId: privateLead, note: 'Mismatched' })
        .expect(409);
      const decision = {
        action: 'link',
        leadId: leadA,
        note: 'Verified business conversation',
      };
      const results = await Promise.all([
        inbox('post', `${path}/resolve`, managerCookie).send(decision),
        inbox('post', `${path}/resolve`, managerCookie).send(decision),
      ]);
      expect(results.map(({ status }) => status).sort((a, b) => a - b)).toEqual(
        [200, 409],
      );
      expect(results.find(({ status }) => status === 200)?.body).toMatchObject({
        message: {
          id: message.id,
          leadId: leadA,
          reviewedBy: managerId,
          originalReviewReason: 'unsupported_or_empty_message',
        },
        lead: { id: leadA, assignedTo: agentId },
      });
      const audit = await testDb.db
        .select()
        .from(crmLeadActivities)
        .where(
          sql`${crmLeadActivities.details}->>'inboundMessageId' = ${message.id}`,
        );
      expect(audit).toEqual([
        expect.objectContaining({
          type: 'whatsapp_message',
          performedBy: managerId,
          details: expect.objectContaining({
            reviewResolution: expect.objectContaining({
              note: decision.note,
              originalReviewReason: 'unsupported_or_empty_message',
              action: 'link',
            }),
          }),
        }),
      ]);
      const response = await request(app.getHttpServer())
        .get(`/leads/${leadA}/activities`)
        .set('Cookie', agentCookie)
        .expect(200);
      expect(
        response.body.items.find(
          (row: { activity: { id: string } }) =>
            row.activity.id === audit[0].id,
        ).activity.details,
      ).not.toHaveProperty('reviewResolution');
      await inbox('get', path, managerCookie).expect(404);
    });

    it('rolls back failed lead creation, resolves retries once and protects BSUID-only messages', async () => {
      await sendWhatsApp('inbox-bsuid-review', undefined, 'text', undefined, {
        bsuid: 'US.ReviewMissing50',
      }).expect(200);
      const [unverified] = await testDb.db
        .select()
        .from(inbound)
        .where(eq(inbound.providerMessageId, 'inbox-bsuid-review'));
      const bsuid = await inbox(
        'get',
        `/review/${unverified.id}`,
        managerCookie,
      ).expect(200);
      expect(bsuid.body).toMatchObject({
        verifiedPhone: null,
        potentialLeads: [],
      });
      await inbox('post', `/review/${unverified.id}/resolve`, managerCookie)
        .send({ action: 'link', leadId: leadA, note: 'Has no verified phone' })
        .expect(409);
      await review(unverified.id, { action: 'link', leadId: leadA }).expect(
        409,
      );
      await inbox('post', `/review/${unverified.id}/resolve`, managerCookie)
        .send({ action: 'create_lead', note: 'Has no verified phone' })
        .expect(409);

      await sendWhatsApp(
        'inbox-create-rollback',
        '12025550152',
        'location',
      ).expect(200);
      await processor.processPendingMessages();
      const [unlinked] = await testDb.db
        .select()
        .from(inbound)
        .where(eq(inbound.providerMessageId, 'inbox-create-rollback'));
      const path = `/review/${unlinked.id}/resolve`;
      const decision = {
        action: 'create_lead',
        lead: { propertyInterest: 'Verified review prospect' },
        note: 'Confirmed sender',
      };
      await testDb.db.execute(sql`
        CREATE FUNCTION test_fail_inbox_link() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN
          IF NEW.type = 'whatsapp_message' THEN RAISE EXCEPTION 'Test-only inbox failure'; END IF;
          RETURN NEW;
        END;
        $$;
        CREATE TRIGGER test_fail_inbox_link BEFORE INSERT ON crm_lead_activities
          FOR EACH ROW EXECUTE FUNCTION test_fail_inbox_link();
      `);
      try {
        const before = await testDb.db
          .select({ total: count() })
          .from(crmLeads);
        await inbox('post', path, managerCookie).send(decision).expect(500, {
          statusCode: 500,
          message: 'Unable to complete the WhatsApp inbox request',
        });
        expect(
          await testDb.db.select({ total: count() }).from(crmLeads),
        ).toEqual(before);
        const [row] = await testDb.db
          .select()
          .from(inbound)
          .where(eq(inbound.id, unlinked.id));
        const [thread] = await testDb.db
          .select()
          .from(conversations)
          .where(eq(conversations.id, unlinked.conversationId!));
        expect(row).toMatchObject({
          processingStatus: 'needs_review',
          leadId: null,
        });
        expect(thread.contactId).toBeNull();
        expect(
          await testDb.db
            .select()
            .from(crmContacts)
            .where(eq(crmContacts.phoneE164, '+12025550152')),
        ).toHaveLength(0);
      } finally {
        await testDb.db.execute(
          sql`DROP TRIGGER test_fail_inbox_link ON crm_lead_activities`,
        );
        await testDb.db.execute(sql`DROP FUNCTION test_fail_inbox_link()`);
      }
      const resolved = await Promise.all([
        inbox('post', path, managerCookie).send(decision),
        inbox('post', path, managerCookie).send(decision),
      ]);
      expect(
        resolved.map(({ status }) => status).sort((a, b) => a - b),
      ).toEqual([200, 409]);
      const created = resolved.find(({ status }) => status === 200)!.body;
      expect(created.lead).toMatchObject({
        assignedTo: null,
        propertyInterest: 'Verified review prospect',
        status: 'new',
      });
      const activities = await testDb.db
        .select()
        .from(crmLeadActivities)
        .where(eq(crmLeadActivities.leadId, created.lead.id));
      expect(activities.map(({ type }) => type)).toEqual(
        expect.arrayContaining(['created', 'whatsapp_message']),
      );
      expect(activities).toHaveLength(2);
      expect(
        await testDb.db
          .select()
          .from(crmLeads)
          .where(eq(crmLeads.propertyInterest, 'Verified review prospect')),
      ).toHaveLength(1);
    });
  });
});
