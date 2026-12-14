import { prisma } from '@workproof/db';
import { afterAll, describe, expect, it } from 'vitest';
import { addMember, verifiedOwner } from '../helpers';
import { jobSetup, move, newJob } from '../jobs-fixture';

const RANGE = 'from=2030-01-01&to=2030-01-31';

/** Makes a signed-in person a platform admin with two-step sign-in switched on. */
async function platformAdmin(c: Awaited<ReturnType<typeof verifiedOwner>>, mfa = true) {
  const me = (await c.get('/api/v1/auth/me')).body.data;
  await prisma.user.update({
    where: { id: me.user.id },
    data: { isPlatformAdmin: true, mfaEnabledAt: mfa ? new Date() : null },
  });
  return me.user.id as string;
}

/** F13 reports, F14 integrations, F15 AI and F16 platform over HTTP against Postgres (DB_TESTS=1). */
describe.skipIf(process.env.DB_TESTS !== '1')('F13-F16', () => {
  afterAll(() => prisma.$disconnect());

  describe('F13 reports', () => {
    it('operations report states its time zone, currency, range and generation time', async () => {
      const s = await jobSetup();
      const job = await newJob(s, { assigneeIds: [s.staff.userId] });
      await move(s.staff, job.id, 'ACCEPTED');
      const res = await s.owner.get(`/api/v1/reports/operations?${RANGE}`);
      expect(res.status).toBe(200);
      expect(res.body.data.meta).toMatchObject({
        timeZone: 'Asia/Colombo',
        currency: 'LKR',
        from: '2030-01-01',
        to: '2030-01-31',
      });
      expect(Date.parse(res.body.data.meta.generatedAt)).not.toBeNaN();
      expect(res.body.data.jobsByStatus).toEqual({ ACCEPTED: 1 });
      expect(res.body.data.workload).toEqual([
        expect.objectContaining({ userId: s.staff.userId, jobs: 1, scheduledHours: 2 }),
      ]);
    });

    it('receivables age what customers owe', async () => {
      const s = await jobSetup();
      const inv = await s.owner.post('/api/v1/invoices', {
        customerId: s.customerId,
        dueAt: '2020-01-01',
        lines: [{ description: 'Service', quantity: '1', unitPrice: '1000' }],
      });
      await s.owner.post(`/api/v1/invoices/${inv.body.data.id}/issue`, {});
      const r = (await s.owner.get(`/api/v1/reports/receivables?${RANGE}`)).body.data;
      expect(r).toMatchObject({ total: '1000.00', overdue: '1000.00' });
      expect(r.customers[0]).toMatchObject({
        customer: 'Lakeside Hotel',
        d90_plus: '1000.00',
        total: '1000.00',
      });
    });

    it('AC-14: exports need report.export and only include what the person may see', async () => {
      const s = await jobSetup();
      const kandy = (await s.owner.post('/api/v1/branches', { name: 'Kandy' })).body.data.id;
      const galle = (await s.owner.post('/api/v1/branches', { name: 'Galle' })).body.data.id;
      await newJob(s, { branchId: kandy, title: 'Kandy job' });
      await newJob(s, {
        branchId: galle,
        title: 'Galle job',
        scheduledStart: '2030-01-08T03:30:00.000Z',
        scheduledEnd: '2030-01-08T05:30:00.000Z',
      });
      const manager = await addMember(s.owner, 'operations_manager', { branchId: kandy });

      // report.read but no report.export: the screen yes, the download no.
      expect((await manager.get(`/api/v1/reports/operations?${RANGE}`)).status).toBe(200);
      expect((await manager.get(`/api/v1/reports/operations?${RANGE}&format=csv`)).status).toBe(
        403,
      );
      expect((await s.staff.get(`/api/v1/reports/operations?${RANGE}`)).status).toBe(403);
      // Branch-limited: only their branch's jobs.
      expect(
        (await manager.get(`/api/v1/reports/operations?${RANGE}`)).body.data.jobsByStatus,
      ).toEqual({ SCHEDULED: 1 });

      const csv = await s.owner.agent.get(`/api/v1/reports/operations?${RANGE}&format=csv`);
      expect(csv.status).toBe(200);
      expect(csv.headers['content-type']).toContain('text/csv');
      expect(csv.text).toContain('"timeZone","Asia/Colombo"');
      expect(csv.text).toContain('"currency","LKR"');
      expect(csv.text).toContain('"SCHEDULED","2"');
      const log = (await s.owner.get('/api/v1/activity?action=report.exported')).body.data;
      expect(log).toHaveLength(1);
    });

    it('overview gives the dashboard numbers', async () => {
      const s = await jobSetup();
      await newJob(s, {
        scheduledStart: '2020-01-06T03:30:00.000Z',
        scheduledEnd: '2020-01-06T05:30:00.000Z',
        assigneeIds: [s.staff.userId],
        overrideReason: 'Back-dated entry',
      });
      const o = (await s.owner.get('/api/v1/reports/overview')).body.data;
      expect(o).toMatchObject({
        overdueJobs: 1,
        pendingApprovals: 0,
        receivables: { outstanding: '0.00' },
      });
    });
  });

  describe('F14 integrations', () => {
    it('stores secrets encrypted and never returns them; disconnecting deletes them', async () => {
      const s = await jobSetup();
      expect(
        (await s.owner.put('/api/v1/integrations/sms', { values: { senderId: 'WP' } })).status,
      ).toBe(400);
      const res = await s.owner.put('/api/v1/integrations/sms', {
        values: {
          service: 'twilio',
          accountId: 'AC123',
          senderId: 'WorkProof',
          apiKey: 'sk_live_secret_value',
        },
      });
      expect(res.status).toBe(200);
      const sms = res.body.data.find((i: { provider: string }) => i.provider === 'sms');
      expect(sms).toMatchObject({ status: 'CONNECTED', ready: true });
      expect(sms.fields).toEqual([
        { key: 'service', secret: false, choices: ['notifylk', 'twilio'], value: 'twilio' },
        { key: 'accountId', secret: false, value: 'AC123' },
        { key: 'senderId', secret: false, value: 'WorkProof' },
        { key: 'apiKey', secret: true, isSet: true },
      ]);
      expect(JSON.stringify(res.body)).not.toContain('sk_live_secret_value');
      const tenantId = (await s.owner.get('/api/v1/auth/me')).body.data.activeTenant.id;
      const row = await prisma.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT set_config('app.tenant_id', ${tenantId}, true)`;
        return tx.integration.findFirst({ where: { provider: 'sms' } });
      });
      expect(row?.credentials).not.toContain('sk_live_secret_value');

      const off = await s.owner.post('/api/v1/integrations/sms/disconnect');
      expect(off.body.data.find((i: { provider: string }) => i.provider === 'sms')).toMatchObject({
        status: 'DISCONNECTED',
      });
      expect((await s.staff.get('/api/v1/integrations')).status).toBe(403);
    });

    it('a provider event that cannot be processed is dead-lettered and the admins are told', async () => {
      const s = await jobSetup();
      await s.owner.put('/api/v1/integrations/payments', {
        values: { providerName: 'TestPay', webhookSecret: 'whsec_abcdefghijk' },
      });
      const tenantId = (await s.owner.get('/api/v1/auth/me')).body.data.activeTenant.id;
      const { signWebhook } = await import('../../src/common/security/webhook-signature');
      const request = (await import('supertest')).default;
      const { app } = await import('../helpers');
      const body = JSON.stringify({
        eventId: 'evt_bad',
        type: 'payment.succeeded',
        invoiceId: '00000000-0000-4000-8000-000000000000',
        amount: '10',
        currency: 'LKR',
        paidAt: new Date().toISOString(),
      });
      const ts = String(Math.floor(Date.now() / 1000));
      const res = await request(app)
        .post(`/api/v1/integrations/webhooks/payments/${tenantId}`)
        .set('Content-Type', 'application/json')
        .set('x-workproof-timestamp', ts)
        .set('x-workproof-signature', signWebhook(body, ts, 'whsec_abcdefghijk'))
        .send(body);
      expect(res.status).toBe(200);
      const list = (await s.owner.get('/api/v1/integrations')).body.data;
      expect(list.find((i: { provider: string }) => i.provider === 'payments')).toMatchObject({
        status: 'ERROR',
      });
      const inbox = (await s.owner.get('/api/v1/notifications')).body.data;
      expect(inbox.some((n: { eventType: string }) => n.eventType === 'integration.failed')).toBe(
        true,
      );
    });
  });

  describe('F15 AI', () => {
    it('is off until a key is connected; then gives a labelled draft from figures only, and logs the call', async () => {
      const s = await jobSetup();
      expect(
        (await s.owner.post('/api/v1/ai/report-summary', { from: '2030-01-01', to: '2030-01-31' }))
          .status,
      ).toBe(409);
      await s.owner.put('/api/v1/integrations/openai', {
        values: { apiKey: 'sk-test-ai', model: 'gpt-4o-mini' },
      });
      const res = await s.owner.post('/api/v1/ai/report-summary', {
        from: '2030-01-01',
        to: '2030-01-31',
      });
      expect(res.status).toBe(200);
      expect(res.body.data).toMatchObject({
        aiGenerated: true,
        promptVersion: 'report-summary-v1',
      });
      expect(res.body.data.sources).toMatchObject({ currency: 'LKR', completedJobs: 0 });
      // Figures only: no customer names reach the model.
      expect(JSON.stringify(res.body.data.sources)).not.toContain('Lakeside');
      const tenantId = (await s.owner.get('/api/v1/auth/me')).body.data.activeTenant.id;
      const logged = await prisma.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT set_config('app.tenant_id', ${tenantId}, true)`;
        return tx.aiRequest.findMany();
      });
      expect(logged).toEqual([
        expect.objectContaining({
          feature: 'report_summary',
          outcome: 'ok',
          promptVersion: 'report-summary-v1',
        }),
      ]);
      expect(
        (await s.staff.post('/api/v1/ai/report-summary', { from: '2030-01-01', to: '2030-01-31' }))
          .status,
      ).toBe(403);
    });
  });

  describe('F16 platform administration', () => {
    it('only platform admins with two-step sign-in get in', async () => {
      const owner = await verifiedOwner();
      expect((await owner.get('/api/v1/admin/overview')).status).toBe(403);
      await platformAdmin(owner, false);
      expect((await owner.get('/api/v1/admin/overview')).status).toBe(403);
      await platformAdmin(owner, true);
      expect((await owner.get('/api/v1/admin/overview')).status).toBe(200);
    });

    it('suspends a company with a reason: its people are signed out and refused; both logs record it', async () => {
      const admin = await verifiedOwner();
      await platformAdmin(admin);
      const s = await jobSetup();
      const tenantId = (await s.owner.get('/api/v1/auth/me')).body.data.activeTenant.id;
      expect((await admin.post(`/api/v1/admin/tenants/${tenantId}/suspend`, {})).status).toBe(400);
      const res = await admin.post(`/api/v1/admin/tenants/${tenantId}/suspend`, {
        reason: 'Unpaid for 90 days',
      });
      expect(res.status).toBe(200);
      expect((await s.owner.get('/api/v1/jobs')).status).toBe(401);
      const log = (await admin.get(`/api/v1/admin/audit?tenantId=${tenantId}`)).body.data;
      expect(log[0]).toMatchObject({ action: 'tenant.suspended', reason: 'Unpaid for 90 days' });

      await admin.post(`/api/v1/admin/tenants/${tenantId}/reactivate`, { reason: 'Paid in full' });
      const events = await prisma.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT set_config('app.tenant_id', ${tenantId}, true)`;
        return tx.activityEvent.findMany({
          where: { action: { startsWith: 'tenant.' } },
          orderBy: { occurredAt: 'asc' },
        });
      });
      expect(events.map((e) => [e.action, e.source])).toEqual([
        ['tenant.created', 'user'],
        ['tenant.suspended', 'platform'],
        ['tenant.reactivated', 'platform'],
      ]);
    });

    it('plans switch modules on and off for a company (API enforced)', async () => {
      const admin = await verifiedOwner();
      await platformAdmin(admin);
      const s = await jobSetup();
      const tenantId = (await s.owner.get('/api/v1/auth/me')).body.data.activeTenant.id;
      const plan = await admin.post('/api/v1/admin/plans', {
        key: `basic_${Date.now()}`,
        name: 'Basic',
        priceMonthly: '9.99',
        currency: 'USD',
        limits: { users: 3 },
        modules: ['evidence'],
      });
      expect(plan.status).toBe(201);
      expect((await s.owner.get('/api/v1/invoices')).status).toBe(200);
      await admin.put(`/api/v1/admin/tenants/${tenantId}/subscription`, {
        planId: plan.body.data.id,
        status: 'ACTIVE',
        currentPeriodEnd: '2031-01-01T00:00:00Z',
      });
      expect((await s.owner.get('/api/v1/invoices')).status).toBe(403);
      const mine = (await s.owner.get('/api/v1/company/subscription')).body.data;
      expect(mine).toMatchObject({
        status: 'ACTIVE',
        plan: { name: 'Basic', priceMonthly: '9.99' },
        modules: ['core', 'evidence'],
      });
      expect(mine.usage).toMatchObject({ users: 2 });
    });

    it('support access needs a reason, a second admin and a time limit; every use is recorded in the company log', async () => {
      const a = await verifiedOwner();
      const b = await verifiedOwner();
      await platformAdmin(a);
      await platformAdmin(b);
      const s = await jobSetup();
      const tenantId = (await s.owner.get('/api/v1/auth/me')).body.data.activeTenant.id;
      expect((await a.get(`/api/v1/admin/tenants/${tenantId}/support-view`)).status).toBe(403);
      const req = await a.post('/api/v1/admin/support-access', {
        tenantId,
        reason: 'Customer ticket 4411: invoices missing',
        hours: 1,
      });
      expect(req.status).toBe(201);
      expect(
        (
          await a.post(`/api/v1/admin/support-access/${req.body.data.id}/decision`, {
            approve: true,
          })
        ).status,
      ).toBe(403);
      const approved = await b.post(`/api/v1/admin/support-access/${req.body.data.id}/decision`, {
        approve: true,
      });
      expect(approved.body.data).toMatchObject({ status: 'APPROVED', active: true });
      const view = await a.get(`/api/v1/admin/tenants/${tenantId}/support-view`);
      expect(view.status).toBe(200);
      expect(view.body.data).toMatchObject({
        customers: 1,
        grant: { reason: 'Customer ticket 4411: invoices missing' },
      });
      // The company can see that support looked.
      const companyLog = (await s.owner.get('/api/v1/activity?action=support_access.used')).body
        .data;
      expect(companyLog[0]).toMatchObject({
        source: 'platform',
        reason: 'Customer ticket 4411: invoices missing',
      });
      await b.post(`/api/v1/admin/support-access/${req.body.data.id}/revoke`);
      expect((await a.get(`/api/v1/admin/tenants/${tenantId}/support-view`)).status).toBe(403);
    });
  });
});
