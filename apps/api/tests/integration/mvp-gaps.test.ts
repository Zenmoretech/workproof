import { prisma, withTenant } from '@workproof/db';
import sharp from 'sharp';
import { afterAll, describe, expect, it } from 'vitest';
import { sentEmails } from '../../src/adapters/email/provider';
import { makeThumbnail } from '../../src/modules/evidence/thumbnails';
import { client, ORIGIN } from '../helpers';
import { jobSetup, move, newJob, type Client, type Setup } from '../jobs-fixture';

/**
 * First-release gaps over HTTP against Postgres (DB_TESTS=1): customer history,
 * projects, edit conflicts, the evidence library with thumbnails, and staff time.
 */

function approvalToken(email: string) {
  const mail = [...sentEmails]
    .reverse()
    .find((m) => m.to === email && m.text.includes('/approve/'));
  const token = mail?.text.match(/\/approve\/([A-Za-z0-9_-]+)/)?.[1];
  if (!token) throw new Error(`no approval link for ${email}`);
  return token;
}

async function photo() {
  return sharp({ create: { width: 800, height: 600, channels: 3, background: '#3a7' } })
    .png()
    .toBuffer();
}

async function upload(c: Client, jobId: string, bytes: Buffer) {
  const link = await c.post(`/api/v1/jobs/${jobId}/evidence/upload-url`, {
    fileName: 'after.png',
    mediaType: 'image/png',
    sizeBytes: bytes.length,
    evidenceType: 'AFTER',
  });
  expect(link.status, JSON.stringify(link.body)).toBe(201);
  await c.agent
    .put(link.body.data.upload.url)
    .set('Origin', ORIGIN)
    .set('Content-Type', 'image/png')
    .send(bytes);
  const done = await c.post(`/api/v1/jobs/${jobId}/evidence/complete`, {
    evidenceId: link.body.data.evidenceId,
  });
  expect(done.status, JSON.stringify(done.body)).toBe(200);
  return done.body.data as { id: string; scanStatus: string };
}

async function workingJob(s: Setup, extra: Record<string, unknown> = {}) {
  const job = await newJob(s, { assigneeIds: [s.staff.userId], ...extra });
  await move(s.staff, job.id, 'ACCEPTED');
  await move(s.staff, job.id, 'IN_PROGRESS');
  return job;
}

describe.skipIf(process.env.DB_TESTS !== '1')('first-release gaps', () => {
  afterAll(() => prisma.$disconnect());

  describe('customer history (spec §6.3)', () => {
    it('shows jobs, quotes, invoices, payments and complaints, each only to people allowed to see them', async () => {
      const s = await jobSetup();
      const email = `desk-${Date.now()}@example.com`;
      await s.owner.patch(`/api/v1/customers/${s.customerId}`, { email });

      // A job the customer rejects: their complaint.
      const job = await workingJob(s, { approvalPolicy: 'CUSTOMER' });
      expect((await s.staff.post(`/api/v1/jobs/${job.id}/submit`, {})).status).toBe(200);
      const view = await client().get(`/api/v1/approvals/link/${approvalToken(email)}`);
      const reject = await client().post(
        `/api/v1/approvals/link/${approvalToken(email)}/decision`,
        {
          decision: 'rejected',
          comment: 'The tiles by the door are cracked',
          requestVersion: view.body.data.requestVersion,
        },
      );
      expect(reject.status, JSON.stringify(reject.body)).toBe(200);

      const line = { description: 'Repair', quantity: '1', unitPrice: '2500', taxRate: '0' };
      expect(
        (await s.owner.post('/api/v1/quotes', { customerId: s.customerId, lines: [line] })).status,
      ).toBe(201);
      const inv = await s.owner.post('/api/v1/invoices', {
        customerId: s.customerId,
        lines: [line],
      });
      await s.owner.post(`/api/v1/invoices/${inv.body.data.id}/issue`, {});
      await s.owner.agent
        .post(`/api/v1/invoices/${inv.body.data.id}/payments`)
        .set('Origin', ORIGIN)
        .set('Idempotency-Key', `pay-${Date.now()}`)
        .send({ amount: '1000', method: 'CASH', paidAt: new Date().toISOString() });

      const h = (await s.owner.get(`/api/v1/customers/${s.customerId}/history`)).body.data;
      expect(h.jobs.count).toBe(1);
      expect(h.jobs.recent[0]).toMatchObject({ id: job.id, status: 'REWORK_REQUIRED' });
      expect(h.quotes.count).toBe(1);
      expect(h.invoices).toMatchObject({
        count: 1,
        outstanding: [{ currency: 'LKR', amount: '1500.00' }],
      });
      expect(h.payments.recent).toEqual([
        expect.objectContaining({ amount: '1000.00', method: 'CASH' }),
      ]);
      expect(h.complaints.recent).toEqual([
        expect.objectContaining({ kind: 'rejected', comment: 'The tiles by the door are cracked' }),
      ]);

      // Field staff see their own jobs but no money.
      const staffView = await s.staff.get(`/api/v1/customers/${s.customerId}/history`);
      if (staffView.status === 200) {
        expect(staffView.body.data.quotes).toBeNull();
        expect(staffView.body.data.invoices).toBeNull();
        expect(staffView.body.data.payments).toBeNull();
      } else {
        expect(staffView.status).toBe(403);
      }

      // Another company cannot even tell the customer exists.
      const other = await jobSetup();
      expect((await other.owner.get(`/api/v1/customers/${s.customerId}/history`)).status).toBe(404);
    });
  });

  describe('projects (spec §5 /app/projects)', () => {
    it('groups a customer’s jobs, totals money against the budget and refuses stale edits', async () => {
      const s = await jobSetup();
      const created = await s.owner.post('/api/v1/projects', {
        customerId: s.customerId,
        siteId: s.siteId,
        name: 'Lobby refit',
        startDate: '2030-01-01',
        endDate: '2030-03-31',
        budget: '50000',
      });
      expect(created.status, JSON.stringify(created.body)).toBe(201);
      const p = created.body.data;
      expect(p).toMatchObject({
        number: expect.stringMatching(/^P-\d+$/),
        status: 'PLANNED',
        budget: '50000.00',
        version: 1,
      });

      const job = await newJob(s, { projectId: p.id });
      const inv = await s.owner.post('/api/v1/invoices', {
        customerId: s.customerId,
        jobId: job.id,
        lines: [{ description: 'Stage 1', quantity: '1', unitPrice: '20000', taxRate: '0' }],
      });
      await s.owner.post(`/api/v1/invoices/${inv.body.data.id}/issue`, {});
      // Only approved expenses count against the budget: this one is still waiting.
      const exp = await s.owner.post('/api/v1/expenses', {
        jobId: job.id,
        category: 'MATERIALS',
        amount: '8000',
        occurredAt: '2030-01-08',
      });
      expect(exp.status, JSON.stringify(exp.body)).toBe(201);

      const detail = (await s.owner.get(`/api/v1/projects/${p.id}`)).body.data;
      expect(detail.jobs).toEqual([expect.objectContaining({ id: job.id })]);
      expect(detail.finance).toMatchObject({
        invoiced: '20000.00',
        expenses: '0.00',
        budgetLeft: '50000.00',
      });

      const list = (await s.owner.get('/api/v1/projects')).body.data;
      expect(list).toEqual([
        expect.objectContaining({ id: p.id, jobs: { total: 1, completed: 0 } }),
      ]);

      // Optimistic locking: an edit made from an old copy is refused.
      const first = await s.owner.patch(`/api/v1/projects/${p.id}`, {
        status: 'ACTIVE',
        version: 1,
      });
      expect(first.body.data.version).toBe(2);
      const stale = await s.owner.patch(`/api/v1/projects/${p.id}`, {
        name: 'Old copy',
        version: 1,
      });
      expect(stale.status).toBe(409);
      expect(stale.body.error.details).toEqual([{ field: 'version', issue: 'stale' }]);

      // A job cannot join another customer's project; staff cannot create projects.
      const otherCustomer = await s.owner.post('/api/v1/customers', {
        customerType: 'BUSINESS',
        name: 'Hill Cafe',
      });
      const wrong = await s.owner.post('/api/v1/jobs', {
        customerId: otherCustomer.body.data.id,
        title: 'Wrong project',
        projectId: p.id,
      });
      expect(wrong.status).toBe(400);
      expect(
        (await s.staff.post('/api/v1/projects', { customerId: s.customerId, name: 'X' })).status,
      ).toBe(403);

      const other = await jobSetup();
      expect((await other.owner.get(`/api/v1/projects/${p.id}`)).status).toBe(404);
    });
  });

  describe('edit conflicts on jobs, quotes and invoices (spec §12)', () => {
    it('refuses an edit made from an out-of-date copy', async () => {
      const s = await jobSetup();
      const job = await newJob(s);
      const v = (await s.owner.get(`/api/v1/jobs/${job.id}`)).body.data.version;
      const a = await s.owner.patch(`/api/v1/jobs/${job.id}`, {
        title: 'First editor',
        version: v,
      });
      expect(a.status, JSON.stringify(a.body)).toBe(200);
      expect(a.body.data.version).toBe(v + 1);
      const b = await s.owner.patch(`/api/v1/jobs/${job.id}`, {
        title: 'Second editor',
        version: v,
      });
      expect(b.status).toBe(409);
      expect((await s.owner.get(`/api/v1/jobs/${job.id}`)).body.data.title).toBe('First editor');
      // No version: still accepted (older clients), and still counted.
      expect(
        (await s.owner.patch(`/api/v1/jobs/${job.id}`, { title: 'Third' })).body.data.version,
      ).toBe(v + 2);

      const line = { description: 'Visit', quantity: '1', unitPrice: '100', taxRate: '0' };
      const q = (await s.owner.post('/api/v1/quotes', { customerId: s.customerId, lines: [line] }))
        .body.data;
      expect(
        (await s.owner.patch(`/api/v1/quotes/${q.id}`, { notes: 'A', version: q.version })).status,
      ).toBe(200);
      expect(
        (await s.owner.patch(`/api/v1/quotes/${q.id}`, { notes: 'B', version: q.version })).status,
      ).toBe(409);

      const i = (
        await s.owner.post('/api/v1/invoices', { customerId: s.customerId, lines: [line] })
      ).body.data;
      expect(
        (await s.owner.patch(`/api/v1/invoices/${i.id}`, { notes: 'A', version: i.version }))
          .status,
      ).toBe(200);
      expect(
        (await s.owner.patch(`/api/v1/invoices/${i.id}`, { notes: 'B', version: i.version }))
          .status,
      ).toBe(409);
    });
  });

  describe('evidence library and thumbnails (spec §6.7)', () => {
    it('lists evidence across jobs within each person’s scope, with a preview image', async () => {
      const s = await jobSetup();
      const mine = await workingJob(s);
      const notMine = await newJob(s, { title: 'Office clean' });
      const shot = await photo();
      const e = await upload(s.staff, mine.id, shot);
      expect(e.scanStatus).toBe('NOT_SCANNED');

      // The thumbnail is made in the background; make sure it ran before checking.
      const tenantId = s.owner.me.activeTenant.id as string;
      await makeThumbnail(tenantId, e.id);
      const row = await withTenant(tenantId, (tx) =>
        tx.evidenceFile.findUniqueOrThrow({ where: { id: e.id } }),
      );
      expect(row.thumbnailKey).toBeTruthy();

      const lib = await s.owner.get('/api/v1/evidence');
      expect(lib.status, JSON.stringify(lib.body)).toBe(200);
      expect(lib.body.data).toEqual([
        expect.objectContaining({
          id: e.id,
          thumbnailUrl: expect.stringContaining('/api/v1/storage/'),
          job: expect.objectContaining({
            id: mine.id,
            customer: expect.objectContaining({ name: 'Lakeside Hotel' }),
          }),
        }),
      ]);
      // The preview is a real, smaller image; the original is untouched.
      const thumb = await s.owner.agent
        .get(lib.body.data[0].thumbnailUrl)
        .set('Origin', ORIGIN)
        .buffer(true);
      expect(thumb.status).toBe(200);
      const meta = await sharp(thumb.body as Buffer).metadata();
      expect(meta.format).toBe('webp');
      expect(meta.width).toBeLessThanOrEqual(480);

      // Filters: by job, and nothing for a job type of evidence that is not there.
      expect((await s.owner.get(`/api/v1/evidence?jobId=${notMine.id}`)).body.data).toEqual([]);
      expect((await s.owner.get('/api/v1/evidence?evidenceType=BEFORE')).body.data).toEqual([]);

      // Another company sees nothing of it.
      const other = await jobSetup();
      expect((await other.owner.get('/api/v1/evidence')).body.data).toEqual([]);
    });
  });

  describe('staff time (Staff PWA "Time")', () => {
    it('shows my time per job from start, pause, resume and submit', async () => {
      const s = await jobSetup();
      const job = await workingJob(s);
      const today = new Date().toISOString().slice(0, 10);
      const day = (d: number) => {
        const x = new Date();
        x.setUTCDate(x.getUTCDate() + d);
        return x.toISOString().slice(0, 10);
      };
      const running = (await s.staff.get(`/api/v1/time?from=${day(-1)}&to=${day(1)}`)).body.data;
      expect(running.timeZone).toBe('Asia/Colombo');
      const entries = running.days.flatMap((d: { entries: unknown[] }) => d.entries);
      expect(entries).toEqual([
        expect.objectContaining({ job: expect.objectContaining({ id: job.id }), open: true }),
      ]);

      await move(s.staff, job.id, 'ON_HOLD', { reason: 'Waiting for parts' });
      await move(s.staff, job.id, 'IN_PROGRESS');
      expect((await s.staff.post(`/api/v1/jobs/${job.id}/submit`, {})).status).toBe(200);
      const after = (await s.staff.get(`/api/v1/time?from=${day(-1)}&to=${day(1)}`)).body.data;
      const done = after.days.flatMap((d: { entries: { open: boolean }[] }) => d.entries);
      expect(done).toHaveLength(2); // before the pause and after it
      expect(done.every((x: { open: boolean }) => !x.open)).toBe(true);

      // Someone else's time is not mine; bad ranges are refused.
      expect(
        (await s.owner.get(`/api/v1/time?from=${day(-1)}&to=${day(1)}`)).body.data.days,
      ).toEqual([]);
      expect((await s.staff.get(`/api/v1/time?from=${today}&to=${day(-3)}`)).status).toBe(400);
    });
  });
});
