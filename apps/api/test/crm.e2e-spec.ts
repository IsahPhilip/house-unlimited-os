import { createHmac, randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';

import type { INestApplication } from '@nestjs/common';
import { SchedulerRegistry } from '@nestjs/schedule';
import { Test } from '@nestjs/testing';
import {
  createDatabase,
  crmSchema,
  sql,
  whatsappSchema,
} from '@house-unlimited/database';
import { eq } from 'drizzle-orm';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import request from 'supertest';

import { AuthService } from '../dist/auth/auth.service.js';
import { configureHttp } from '../dist/config/http.js';
import { WhatsAppProcessorService } from '../dist/whatsapp/whatsapp-processor.service.js';

const migrationsFolder = fileURLToPath(
  new URL('../../../packages/database/drizzle/', import.meta.url),
);
const webOrigin = 'http://localhost:3000';
const appSecret = randomBytes(24).toString('hex');
const password = randomBytes(20).toString('hex');
const wabaId = '12345678';
const phoneNumberId = '87654321';
const { whatsappInboundMessages: inbound } = whatsappSchema;
const { crmContacts, crmLeadActivities, crmLeads } = crmSchema;

describe('CRM and WhatsApp API', () => {
  let app: INestApplication;
  let adminDb: ReturnType<typeof createDatabase>;
  let testDb: ReturnType<typeof createDatabase>;
  let processor: WhatsAppProcessorService;
  let managerCookie: string;
  let agentCookie: string;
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
    testDb = createDatabase(testUrl.href);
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
    agentCookie = (await createStaff('sales_executive')).cookie;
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

  async function createStaff(role: 'sales_manager' | 'sales_executive') {
    const email = `${role}@example.test`;
    const { user } = await app.get(AuthService).auth.api.createUser({
      body: { email, name: role, role, password },
    });
    const response = await request(app.getHttpServer())
      .post('/api/auth/sign-in/email')
      .set('Origin', webOrigin)
      .send({ email, password })
      .expect(200);
    const cookies = response.get('Set-Cookie');
    if (!Array.isArray(cookies) || cookies.length === 0)
      throw new Error('Sign-in did not establish a session.');
    return {
      id: user.id,
      cookie: cookies.map((cookie) => cookie.split(';')[0]).join('; '),
    };
  }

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
    from: string,
    type = 'text',
    when = 1_750_000_000,
  ) {
    const body = JSON.stringify({
      object: 'whatsapp_business_account',
      entry: [
        {
          id: wabaId,
          changes: [
            {
              field: 'messages',
              value: {
                metadata: { phone_number_id: phoneNumberId },
                messages: [
                  {
                    from,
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
    await sendWhatsApp('first', '12025550103', 'text', 1_750_000_010).expect(
      200,
      { accepted: 1, duplicates: 0 },
    );
    await sendWhatsApp('first', '12025550103').expect(200, {
      accepted: 0,
      duplicates: 1,
    });
    await sendWhatsApp('second', '12025550103').expect(200);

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
});
