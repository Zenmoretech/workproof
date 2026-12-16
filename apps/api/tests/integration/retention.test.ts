import { existsSync } from 'node:fs';
import path from 'node:path';
import { prisma } from '@workproof/db';
import { afterAll, describe, expect, it } from 'vitest';
import { addMember, client, ORIGIN, registeredOwner, verifiedOwner } from '../helpers';
import { jobSetup, move, newJob, type Client } from '../jobs-fixture';
import {
  clearExpiredSecurityRows,
  closeDueAccounts,
  purgeClosedAccounts,
  purgeDeletedEvidence,
  runRetention,
} from '../../src/modules/retention/retention.service';

const PNG = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  Buffer.from('retention test image body'),
]);
const DAY = 86_400_000;

/**
 * Data retention (docs/legal/retention-schedule.md) over HTTP against Postgres
 * (DB_TESTS=1): Terms re-acceptance, full export, account closure and deletion,
 * legal hold, and the clean-up of deleted files and old security rows.
 */
describe.skipIf(process.env.DB_TESTS !== '1')('Data retention', () => {
  afterAll(() => prisma.$disconnect());

  const tenantOf = async (c: { get: Client['get'] }) =>
    (await c.get('/api/v1/auth/me')).body.data.activeTenant.id as string;

  /** Reads inside one company (RLS), as the app does. */
  const inTenant = <T>(tenantId: string, fn: (tx: typeof prisma) => Promise<T>) =>
    prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT set_config('app.tenant_id', ${tenantId}, true)`;
      return fn(tx as unknown as typeof prisma);
    });

  const del = (c: Client, url: string) => c.agent.delete(url).set('Origin', ORIGIN);

  async function uploadEvidence(c: Client, jobId: string) {
    const link = await c.post(`/api/v1/jobs/${jobId}/evidence/upload-url`, {
      fileName: 'lobby.png',
      mediaType: 'image/png',
      sizeBytes: PNG.length,
      evidenceType: 'AFTER',
    });
    expect(link.status).toBe(201);
    await c.agent
      .put(link.body.data.upload.url)
      .set('Origin', ORIGIN)
      .set('Content-Type', 'image/png')
      .send(PNG);
    const done = await c.post(`/api/v1/jobs/${jobId}/evidence/complete`, {
      evidenceId: link.body.data.evidenceId,
    });
    expect(done.status).toBe(200);
    return done.body.data as { id: string; sha256Hash: string };
  }

  async function workingJob() {
    const s = await jobSetup();
    const job = await newJob(s, { assigneeIds: [s.staff.userId] });
    await move(s.staff, job.id, 'ACCEPTED');
    await move(s.staff, job.id, 'IN_PROGRESS');
    return { s, job };
  }

  const storedFile = (key: string) => path.resolve(process.env.STORAGE_DIR!, key);

  describe('Terms re-acceptance', () => {
    it('asks again when the accepted version is not the current one, and records the new acceptance', async () => {
      const owner = await registeredOwner();
      const me = (await owner.get('/api/v1/auth/me')).body.data;
      expect(me.legal).toMatchObject({ needsAcceptance: false });

      // As if the Terms changed since sign-up: the current version was never accepted.
      await prisma.legalAcceptance.deleteMany({ where: { userId: me.user.id, document: 'terms' } });
      await prisma.legalAcceptance.create({
        data: { userId: me.user.id, document: 'terms', version: '2020-01-01' },
      });
      expect((await owner.get('/api/v1/auth/me')).body.data.legal.needsAcceptance).toBe(true);

      expect((await owner.post('/api/v1/auth/accept-terms', {})).status).toBe(400);
      const accepted = await owner.post('/api/v1/auth/accept-terms', { accept: true });
      expect(accepted.status).toBe(200);
      expect(accepted.body.data.legal.needsAcceptance).toBe(false);

      const rows = await prisma.legalAcceptance.findMany({ where: { userId: me.user.id } });
      expect(rows.map((r) => `${r.document}:${r.version}`).sort()).toEqual(
        [
          'privacy:' + me.legal.privacyVersion,
          'terms:2020-01-01',
          'terms:' + me.legal.termsVersion,
        ].sort(),
      );
      // Accepting again changes nothing.
      await owner.post('/api/v1/auth/accept-terms', { accept: true });
      expect(await prisma.legalAcceptance.count({ where: { userId: me.user.id } })).toBe(3);
    });
  });

  describe('full company export (AC-14)', () => {
    it('only an owner can export, and the file holds only this company, without secrets', async () => {
      const s = await jobSetup();
      await newJob(s, { assigneeIds: [s.staff.userId] });
      const admin = await addMember(s.owner, 'admin');
      const other = await verifiedOwner();
      await other.post('/api/v1/customers', { customerType: 'BUSINESS', name: 'Other Co Client' });

      expect((await s.staff.get('/api/v1/company/export')).status).toBe(403);
      expect((await admin.get('/api/v1/company/export')).status).toBe(403);

      const res = await s.owner.agent.get('/api/v1/company/export').buffer(true);
      expect(res.status).toBe(200);
      expect(res.headers['content-disposition']).toMatch(/attachment; filename="workproof-export-/);
      const text = Buffer.isBuffer(res.body) ? res.body.toString('utf8') : res.text;
      const file = JSON.parse(text);
      expect(file.format).toBe('workproof-company-export');
      expect(file.company.name).toBe(s.owner.input.companyName);
      expect(file.customers.map((c: { name: string }) => c.name)).toEqual(['Lakeside Hotel']);
      expect(file.jobs).toHaveLength(1);
      expect(file.members.map((m: { email: string }) => m.email).sort()).toEqual(
        [s.owner.input.email, s.staff.email, admin.email].sort(),
      );
      expect(text).not.toContain('Other Co Client');
      for (const secret of ['tokenHash', 'passwordHash', 'objectKey', 'credentials', 'mfaSecret']) {
        expect(text).not.toContain(secret);
      }

      const tenantId = await tenantOf(s.owner);
      const logged = await inTenant(tenantId, (tx) =>
        tx.activityEvent.findFirst({ where: { tenantId, action: 'company.exported' } }),
      );
      expect(logged?.metadata).toMatchObject({ customers: 1, jobs: 1 });
    });
  });

  describe('closing a company account', () => {
    it('owner asks, can cancel, it closes after 30 days and is deleted 60 days later unless on legal hold', async () => {
      const { s, job } = await workingJob();
      const admin = await addMember(s.owner, 'admin');
      const tenantId = await tenantOf(s.owner);
      const evidence = await uploadEvidence(s.staff, job.id);
      const objectKey = (await inTenant(tenantId, (tx) =>
        tx.evidenceFile.findUniqueOrThrow({ where: { id: evidence.id } }),
      ))!.objectKey;
      expect(existsSync(storedFile(objectKey))).toBe(true);

      // Only an owner, and only with the company name typed again.
      expect(
        (await admin.post('/api/v1/company/closure', { confirmName: s.owner.input.companyName }))
          .status,
      ).toBe(403);
      const wrong = await s.owner.post('/api/v1/company/closure', { confirmName: 'Not it' });
      expect(wrong.status).toBe(400);
      expect(wrong.body.error.details[0]).toMatchObject({ field: 'confirmName' });

      const asked = await s.owner.post('/api/v1/company/closure', {
        confirmName: s.owner.input.companyName.toUpperCase(),
        reason: 'Moving to another tool',
      });
      expect(asked.status).toBe(200);
      expect(asked.body.data).toMatchObject({ requested: true, legalHold: false });
      const closesAt = Date.parse(asked.body.data.closesAt);
      expect(Math.abs(closesAt - (Date.now() + 30 * DAY))).toBeLessThan(60_000);
      expect(Date.parse(asked.body.data.deleteAfter) - closesAt).toBe(60 * DAY);
      expect(
        (await s.owner.post('/api/v1/company/closure', { confirmName: s.owner.input.companyName }))
          .status,
      ).toBe(409);
      // Everyone sees when it closes.
      expect((await s.staff.get('/api/v1/auth/me')).body.data.activeTenant.closesAt).toBe(
        asked.body.data.closesAt,
      );

      // Changing your mind.
      expect((await del(admin, '/api/v1/company/closure')).status).toBe(403);
      const cancelled = await del(s.owner, '/api/v1/company/closure');
      expect(cancelled.status).toBe(200);
      expect(cancelled.body.data).toMatchObject({ requested: false, closesAt: null });
      expect((await del(s.owner, '/api/v1/company/closure')).status).toBe(409);

      const again = await s.owner.post('/api/v1/company/closure', {
        confirmName: s.owner.input.companyName,
      });
      expect(again.status).toBe(200);

      // Nothing happens before the export window ends.
      await closeDueAccounts(new Date(Date.now() + 29 * DAY));
      expect((await s.owner.get('/api/v1/company')).status).toBe(200);

      // After 30 days it closes: nobody can open it, everyone is signed out.
      await closeDueAccounts(new Date(Date.parse(again.body.data.closesAt) + 60_000));
      const closed = await prisma.tenant.findUniqueOrThrow({ where: { id: tenantId } });
      expect(closed.status).toBe('CLOSED');
      expect(closed.closedAt).not.toBeNull();
      expect((await s.owner.get('/api/v1/company')).status).toBeGreaterThanOrEqual(401);
      const actions = await inTenant(tenantId, (tx) =>
        tx.activityEvent.findMany({
          where: { tenantId, action: { startsWith: 'company.closure' } },
          select: { action: true, reason: true },
          orderBy: { occurredAt: 'asc' },
        }),
      );
      expect(actions).toEqual([
        { action: 'company.closure_requested', reason: 'Moving to another tool' },
        { action: 'company.closure_cancelled', reason: null },
        { action: 'company.closure_requested', reason: null },
      ]);

      // 60 days after closing, but on legal hold: nothing is deleted, even directly.
      await prisma.tenant.update({
        where: { id: tenantId },
        data: {
          closedAt: new Date(Date.now() - 61 * DAY),
          legalHoldAt: new Date(),
          legalHoldReason: 'Court order',
        },
      });
      await purgeClosedAccounts(new Date());
      expect(await prisma.tenant.count({ where: { id: tenantId } })).toBe(1);
      await expect(
        prisma.$queryRaw`SELECT workproof_purge_tenant(${tenantId}::uuid)`,
      ).rejects.toThrow();
      expect(existsSync(storedFile(objectKey))).toBe(true);

      // Hold lifted: the files and every record go; a note stays in the platform audit.
      await prisma.tenant.update({
        where: { id: tenantId },
        data: { legalHoldAt: null, legalHoldReason: null },
      });
      expect(await purgeClosedAccounts(new Date())).toBeGreaterThanOrEqual(1);
      expect(await prisma.tenant.count({ where: { id: tenantId } })).toBe(0);
      expect(existsSync(storedFile(objectKey))).toBe(false);
      const left = await inTenant(tenantId, async (tx) => ({
        jobs: await tx.job.count(),
        evidence: await tx.evidenceFile.count(),
        activity: await tx.activityEvent.count(),
        customers: await tx.customer.count(),
      }));
      expect(left).toEqual({ jobs: 0, evidence: 0, activity: 0, customers: 0 });
      expect(await prisma.membership.count({ where: { tenantId } })).toBe(0);
      const note = await prisma.platformAuditEvent.findFirst({
        where: { tenantId, action: 'tenant.purged' },
      });
      expect(note?.metadata).toMatchObject({ name: s.owner.input.companyName });
      // People keep their own sign-in, without the company.
      expect(await prisma.user.count({ where: { email: s.staff.email } })).toBe(1);
    });

    it('the database refuses to delete a company that is not closed', async () => {
      const owner = await registeredOwner();
      const tenantId = await tenantOf(owner);
      await expect(
        prisma.$queryRaw`SELECT workproof_purge_tenant(${tenantId}::uuid)`,
      ).rejects.toThrow();
      expect(await prisma.tenant.count({ where: { id: tenantId } })).toBe(1);
    });
  });

  describe('deleted evidence files', () => {
    it('removes the stored file 30 days after deletion and keeps the record', async () => {
      const { s, job } = await workingJob();
      const tenantId = await tenantOf(s.owner);
      const e = await uploadEvidence(s.staff, job.id);
      await s.owner.post(`/api/v1/jobs/${job.id}/evidence/${e.id}/deletion-request`, {
        reason: 'Shows a customer’s face',
      });
      const decided = await s.owner.post(
        `/api/v1/jobs/${job.id}/evidence/${e.id}/deletion-decision`,
        { approve: true },
      );
      expect(decided.status).toBe(200);
      const row = await inTenant(tenantId, (tx) =>
        tx.evidenceFile.findUniqueOrThrow({ where: { id: e.id } }),
      );
      expect(existsSync(storedFile(row.objectKey))).toBe(true);

      expect(await purgeDeletedEvidence(tenantId, new Date(Date.now() + 29 * DAY))).toBe(0);
      expect(existsSync(storedFile(row.objectKey))).toBe(true);

      // On legal hold the whole retention run leaves it alone.
      await prisma.tenant.update({ where: { id: tenantId }, data: { legalHoldAt: new Date() } });
      await runRetention({ now: new Date(Date.now() + 31 * DAY), tenantIds: [tenantId] });
      expect(existsSync(storedFile(row.objectKey))).toBe(true);
      await prisma.tenant.update({ where: { id: tenantId }, data: { legalHoldAt: null } });

      expect(await purgeDeletedEvidence(tenantId, new Date(Date.now() + 31 * DAY))).toBe(1);
      expect(existsSync(storedFile(row.objectKey))).toBe(false);
      const kept = await inTenant(tenantId, (tx) =>
        tx.evidenceFile.findUniqueOrThrow({ where: { id: e.id } }),
      );
      expect(kept).toMatchObject({
        sha256Hash: e.sha256Hash,
        deletionReason: 'Shows a customer’s face',
      });
      expect(kept.filePurgedAt).not.toBeNull();
      const logged = await inTenant(tenantId, (tx) =>
        tx.activityEvent.count({ where: { entityId: e.id, action: 'evidence.file_purged' } }),
      );
      expect(logged).toBe(1);
      // Only once.
      expect(await purgeDeletedEvidence(tenantId, new Date(Date.now() + 40 * DAY))).toBe(0);
    });
  });

  describe('legal hold', () => {
    it('platform staff switch it on and off with a reason; it stops customer anonymisation', async () => {
      const owner = await verifiedOwner();
      const tenantId = await tenantOf(owner);
      const customer = await owner.post('/api/v1/customers', {
        customerType: 'INDIVIDUAL',
        name: 'Nimal Perera',
      });
      expect(customer.status).toBe(201);

      const staffer = await verifiedOwner();
      const me = (await staffer.get('/api/v1/auth/me')).body.data;
      await prisma.user.update({
        where: { id: me.user.id },
        data: { isPlatformAdmin: true, mfaEnabledAt: new Date() },
      });
      expect(
        (
          await owner.post(`/api/v1/admin/tenants/${tenantId}/legal-hold`, {
            on: true,
            reason: 'x',
          })
        ).status,
      ).toBe(403);
      const on = await staffer.post(`/api/v1/admin/tenants/${tenantId}/legal-hold`, {
        on: true,
        reason: 'Dispute about job J-1001',
      });
      expect(on.status).toBe(200);
      expect(on.body.data).toMatchObject({ legalHoldReason: 'Dispute about job J-1001' });
      expect(on.body.data.legalHoldAt).not.toBeNull();

      const blocked = await owner.post(`/api/v1/customers/${customer.body.data.id}/anonymize`, {});
      expect(blocked.status).toBe(409);
      expect((await owner.get('/api/v1/company/closure')).body.data.legalHold).toBe(true);

      const off = await staffer.post(`/api/v1/admin/tenants/${tenantId}/legal-hold`, {
        on: false,
        reason: 'Dispute settled',
      });
      expect(off.body.data.legalHoldAt).toBeNull();
      expect(
        (await owner.post(`/api/v1/customers/${customer.body.data.id}/anonymize`, {})).status,
      ).toBe(200);

      const audit = await prisma.platformAuditEvent.findMany({
        where: { tenantId, action: { startsWith: 'tenant.legal_hold' } },
        orderBy: { occurredAt: 'asc' },
      });
      expect(audit.map((a) => a.action)).toEqual(['tenant.legal_hold_on', 'tenant.legal_hold_off']);
    });

    it('reopening a closed company withdraws the closure', async () => {
      const owner = await verifiedOwner();
      const tenantId = await tenantOf(owner);
      await owner.post('/api/v1/company/closure', { confirmName: owner.input.companyName });
      await closeDueAccounts(new Date(Date.now() + 31 * DAY));
      expect((await prisma.tenant.findUniqueOrThrow({ where: { id: tenantId } })).status).toBe(
        'CLOSED',
      );

      const staffer = await verifiedOwner();
      const me = (await staffer.get('/api/v1/auth/me')).body.data;
      await prisma.user.update({
        where: { id: me.user.id },
        data: { isPlatformAdmin: true, mfaEnabledAt: new Date() },
      });
      const reopened = await staffer.post(`/api/v1/admin/tenants/${tenantId}/reactivate`, {
        reason: 'Owner changed their mind',
      });
      expect(reopened.status).toBe(200);
      expect(reopened.body.data).toMatchObject({
        status: 'ACTIVE',
        closesAt: null,
        closedAt: null,
      });
    });
  });

  describe('old security rows', () => {
    it('removes sign-ins and one-time links that ended more than 30 days ago', async () => {
      const owner = await registeredOwner();
      const userId = (await owner.get('/api/v1/auth/me')).body.data.user.id as string;
      const old = new Date(Date.now() - 40 * DAY);
      const recent = new Date(Date.now() - 5 * DAY);
      const stale = await prisma.session.create({
        data: { userId, tokenHash: `stale-${userId}`, expiresAt: old },
      });
      const fresh = await prisma.session.create({
        data: { userId, tokenHash: `fresh-${userId}`, expiresAt: recent },
      });
      const usedLink = await prisma.userToken.create({
        data: {
          userId,
          purpose: 'PASSWORD_RESET',
          tokenHash: `used-${userId}`,
          expiresAt: old,
          usedAt: old,
        },
      });

      await clearExpiredSecurityRows(new Date());
      expect(await prisma.session.count({ where: { id: stale.id } })).toBe(0);
      expect(await prisma.session.count({ where: { id: fresh.id } })).toBe(1);
      expect(await prisma.userToken.count({ where: { id: usedLink.id } })).toBe(0);
      // The live sign-in still works.
      expect((await owner.get('/api/v1/auth/me')).status).toBe(200);
      expect((await client().get('/api/v1/auth/me')).status).toBe(401);
    });
  });
});
