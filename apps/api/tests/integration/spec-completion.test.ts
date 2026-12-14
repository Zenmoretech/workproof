import type { AddressInfo } from 'node:net';
import { prisma, withTenant } from '@workproof/db';
import { MODULE_KEYS } from '@workproof/shared';
import { afterAll, describe, expect, it } from 'vitest';
import { addDays, dayIn } from '../../src/common/dates';
import { runSweeps } from '../../src/modules/notifications/sweep';
import {
  generatePlan,
  HORIZON_DAYS,
  occurrences,
} from '../../src/modules/recurring/recurring.service';
import { addMember, app, client, GOOD_PASSWORD, verifiedOwner } from '../helpers';
import { jobSetup, move, newJob, type Client, type Setup } from '../jobs-fixture';

/**
 * The rest of the spec over HTTP against Postgres (DB_TESTS=1): staff skills,
 * copying a job, plan limits, location on evidence, and service plans.
 */

async function tenantOf(c: Client) {
  return (await c.get('/api/v1/auth/me')).body.data.activeTenant.id as string;
}

/** Puts the company on a plan with these limits (through the platform admin API). */
async function onPlan(s: Setup, limits: Record<string, number>) {
  const admin = await verifiedOwner();
  const me = (await admin.get('/api/v1/auth/me')).body.data;
  await prisma.user.update({
    where: { id: me.user.id },
    data: { isPlatformAdmin: true, mfaEnabledAt: new Date() },
  });
  const plan = await admin.post('/api/v1/admin/plans', {
    key: `limit_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    name: 'Small',
    priceMonthly: '5.00',
    currency: 'USD',
    limits,
    modules: MODULE_KEYS,
  });
  expect(plan.status, JSON.stringify(plan.body)).toBe(201);
  const sub = await admin.put(`/api/v1/admin/tenants/${await tenantOf(s.owner)}/subscription`, {
    planId: plan.body.data.id,
    status: 'ACTIVE',
    currentPeriodEnd: '2031-01-01T00:00:00Z',
  });
  expect(sub.status, JSON.stringify(sub.body)).toBe(200);
}

function uploadUrl(c: Client, jobId: string, extra: Record<string, unknown> = {}) {
  return c.post(`/api/v1/jobs/${jobId}/evidence/upload-url`, {
    fileName: 'after.jpg',
    mediaType: 'image/jpeg',
    sizeBytes: 2048,
    evidenceType: 'AFTER',
    ...extra,
  });
}

async function workingJob(s: Setup, extra: Record<string, unknown> = {}) {
  const job = await newJob(s, { assigneeIds: [s.staff.userId], ...extra });
  await move(s.staff, job.id, 'ACCEPTED');
  await move(s.staff, job.id, 'IN_PROGRESS');
  return job;
}

describe.skipIf(process.env.DB_TESTS !== '1')('spec completion', () => {
  afterAll(() => prisma.$disconnect());

  it('staff skills are kept tidy, recorded, and filter the dispatch lanes (spec §6.2, §6.5)', async () => {
    const s = await jobSetup();
    const other = await addMember(s.owner, 'field_staff');
    const res = await s.owner.patch(`/api/v1/users/${s.staff.userId}`, {
      skills: ['Deep cleaning', ' deep cleaning ', 'Plumbing'],
    });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body.data.skills).toEqual(['Deep cleaning', 'Plumbing']);

    const lanes = await s.owner.get(
      '/api/v1/scheduling/staff?from=2030-01-07T00:00:00Z&to=2030-01-08T00:00:00Z&skill=plumbing',
    );
    expect(lanes.status).toBe(200);
    const ids = lanes.body.data.map((l: { userId: string }) => l.userId);
    expect(ids).toEqual([s.staff.userId]);
    expect(ids).not.toContain(other.userId);

    // Field staff cannot change their own skills.
    expect(
      (await s.staff.patch(`/api/v1/users/${s.staff.userId}`, { skills: ['Anything'] })).status,
    ).toBe(403);

    const log = await s.owner.get(`/api/v1/activity?entityType=user&entityId=${s.staff.userId}`);
    expect(JSON.stringify(log.body.data)).toContain('Plumbing');
  });

  it('copies a job as a new draft with the same details but no schedule or people', async () => {
    const s = await jobSetup();
    const job = await newJob(s, {
      assigneeIds: [s.staff.userId],
      instructions: 'Use the side entrance',
      tasks: ['Mop floors', 'Empty bins'],
    });
    const copy = await s.owner.post(`/api/v1/jobs/${job.id}/duplicate`, {});
    expect(copy.status, JSON.stringify(copy.body)).toBe(201);
    expect(copy.body.data.id).not.toBe(job.id);
    expect(copy.body.data).toMatchObject({
      title: job.title,
      instructions: 'Use the side entrance',
      status: 'DRAFT',
      scheduledStart: null,
      assignees: [],
    });
    const full = await s.owner.get(`/api/v1/jobs/${copy.body.data.id}`);
    expect(full.body.data.tasks.map((t: { title: string }) => t.title)).toEqual([
      'Mop floors',
      'Empty bins',
    ]);
    // Field staff cannot create jobs, so they cannot copy them either.
    expect((await s.staff.post(`/api/v1/jobs/${job.id}/duplicate`, {})).status).toBe(403);
  });

  it('plan limits stop new jobs, invitations and uploads past the plan, with a clear reason', async () => {
    const s = await jobSetup();
    // Trial companies (no plan) are not limited.
    const existing = await workingJob(s);
    const first = await uploadUrl(s.staff, existing.id);
    expect(first.status).toBe(201);
    await onPlan(s, { users: 2, jobsPerMonth: 1, storageGb: 1 });

    const job = await s.owner.post('/api/v1/jobs', { customerId: s.customerId, title: 'One more' });
    expect(job.status).toBe(409);
    expect(job.body.error.details).toEqual([{ field: 'plan', issue: 'limit_jobs' }]);

    const invite = await s.owner.post('/api/v1/users', {
      email: `third-${Date.now()}@example.com`,
      roleId: (await s.owner.get('/api/v1/roles')).body.data.find(
        (r: { key: string }) => r.key === 'field_staff',
      ).id,
    });
    expect(invite.status).toBe(409);
    expect(invite.body.error.details).toEqual([{ field: 'plan', issue: 'limit_users' }]);

    expect((await uploadUrl(s.staff, existing.id)).status).toBe(201);
    // Fill the 1 GB with one stored file; the next upload no longer fits.
    await withTenant(await tenantOf(s.owner), (tx) =>
      tx.evidenceFile.update({
        where: { id: first.body.data.evidenceId },
        data: {
          status: 'AVAILABLE',
          sizeBytes: 1024 ** 3 - 1000,
          sha256Hash: 'a'.repeat(64),
          receivedAt: new Date(),
        },
      }),
    );
    const full = await uploadUrl(s.staff, existing.id);
    expect(full.status).toBe(409);
    expect(full.body.error.details).toEqual([{ field: 'plan', issue: 'limit_storage' }]);
  });

  describe('location on evidence (spec §8, §19)', () => {
    async function jobOfType(s: Setup, locationCapture: string) {
      const type = await s.owner.post('/api/v1/job-types', {
        name: `Site visit ${locationCapture} ${Date.now()}`,
        locationCapture,
      });
      expect(type.status, JSON.stringify(type.body)).toBe(201);
      expect(type.body.data.locationCapture).toBe(locationCapture);
      return workingJob(s, { jobTypeId: type.body.data.id });
    }
    const here = { latitude: 6.927079, longitude: 79.861244, accuracyM: 12.6 };

    it('is ignored when the job type does not ask for it (the default)', async () => {
      const s = await jobSetup();
      const job = await workingJob(s);
      const link = await uploadUrl(s.staff, job.id, { location: here });
      expect(link.status).toBe(201);
      const row = await withTenant(await tenantOf(s.owner), (tx) =>
        tx.evidenceFile.findUniqueOrThrow({ where: { id: link.body.data.evidenceId } }),
      );
      expect(row.latitude).toBeNull();
    });

    it('is required when the job type says so, kept as device-reported, and removed after retention', async () => {
      const s = await jobSetup();
      const job = await jobOfType(s, 'REQUIRED');
      const missing = await uploadUrl(s.staff, job.id);
      expect(missing.status).toBe(400);
      expect(missing.body.error.details).toEqual([
        { field: 'location', issue: 'location_required' },
      ]);

      const link = await uploadUrl(s.staff, job.id, { location: here });
      expect(link.status, JSON.stringify(link.body)).toBe(201);
      const tenantId = await tenantOf(s.owner);
      const row = await withTenant(tenantId, (tx) =>
        tx.evidenceFile.findUniqueOrThrow({ where: { id: link.body.data.evidenceId } }),
      );
      expect(Number(row.latitude)).toBeCloseTo(here.latitude, 5);
      expect(row.locationAccuracyM).toBe(13);

      // The company keeps locations for 30 days; a sweep 31 days later removes them.
      expect((await s.owner.patch('/api/v1/company', { locationRetentionDays: 30 })).status).toBe(
        200,
      );
      await runSweeps({ now: new Date(Date.now() + 31 * 86_400_000), tenantIds: [tenantId] });
      const after = await withTenant(tenantId, (tx) =>
        tx.evidenceFile.findUniqueOrThrow({ where: { id: link.body.data.evidenceId } }),
      );
      expect(after.latitude).toBeNull();
      expect(after.longitude).toBeNull();
      expect(after.locationAccuracyM).toBeNull();
    });

    it('is optional when the job type allows it', async () => {
      const s = await jobSetup();
      const job = await jobOfType(s, 'OPTIONAL');
      expect((await uploadUrl(s.staff, job.id)).status).toBe(201);
    });
  });

  describe('service plans (Release 1.1)', () => {
    it('weekly plans repeat on the chosen days every N weeks; monthly plans on a day every N months', () => {
      const weekly = {
        frequency: 'WEEKLY' as const,
        interval: 2,
        weekdays: [1, 4],
        dayOfMonth: null,
        startsOn: '2030-01-07',
        endsOn: null,
      };
      expect(occurrences(weekly, '2030-01-07', '2030-01-27')).toEqual([
        '2030-01-07',
        '2030-01-10',
        '2030-01-21',
        '2030-01-24',
      ]);
      const monthly = {
        frequency: 'MONTHLY' as const,
        interval: 3,
        weekdays: [],
        dayOfMonth: 15,
        startsOn: '2030-01-01',
        endsOn: '2030-12-31',
      };
      expect(occurrences(monthly, '2030-01-01', '2031-06-30')).toEqual([
        '2030-01-15',
        '2030-04-15',
        '2030-07-15',
        '2030-10-15',
      ]);
    });

    it('creates the next two weeks of visits, never twice, and stops while paused', async () => {
      const s = await jobSetup();
      const tenantId = await tenantOf(s.owner);
      const today = dayIn(new Date(), 'Asia/Colombo');
      const startsOn = addDays(today, 2);
      const plan = await s.owner.post('/api/v1/recurring-jobs', {
        customerId: s.customerId,
        siteId: s.siteId,
        title: 'Weekly office clean',
        tasks: ['Vacuum', 'Bins'],
        assigneeIds: [s.staff.userId],
        frequency: 'WEEKLY',
        weekdays: [1, 2, 3, 4, 5, 6, 7],
        startTime: '09:00',
        durationMinutes: 90,
        startsOn,
      });
      expect(plan.status, JSON.stringify(plan.body)).toBe(201);
      const id = plan.body.data.id as string;
      const expected = HORIZON_DAYS - 2 + 1;
      expect(plan.body.data.generatedUntil).toBe(addDays(today, HORIZON_DAYS));

      const visits = await withTenant(tenantId, (tx) =>
        tx.job.findMany({
          where: { recurringJobId: id },
          include: { assignments: true, tasks: true },
          orderBy: { scheduledStart: 'asc' },
        }),
      );
      expect(visits).toHaveLength(expected);
      // 09:00 in Colombo is 03:30 UTC.
      expect(visits[0]!.scheduledStart!.toISOString()).toBe(`${startsOn}T03:30:00.000Z`);
      expect(visits[0]!.scheduledEnd!.getTime() - visits[0]!.scheduledStart!.getTime()).toBe(
        90 * 60_000,
      );
      expect(visits[0]!.assignments.map((a) => a.userId)).toEqual([s.staff.userId]);
      expect(visits[0]!.tasks.map((t) => t.title)).toEqual(['Vacuum', 'Bins']);

      // Running again makes nothing new.
      expect(await generatePlan(tenantId, id)).toBe(0);

      // A week later the sweep adds the next seven days.
      const weekLater = new Date(Date.now() + 7 * 86_400_000);
      await runSweeps({ now: weekLater, tenantIds: [tenantId] });
      const count = () =>
        withTenant(tenantId, (tx) => tx.job.count({ where: { recurringJobId: id } }));
      expect(await count()).toBe(expected + 7);

      // Paused: nothing more.
      const detail = await s.owner.get(`/api/v1/recurring-jobs/${id}`);
      expect(detail.body.data.visits.length).toBeGreaterThan(0);
      const pause = await s.owner.patch(`/api/v1/recurring-jobs/${id}`, {
        active: false,
        version: detail.body.data.version,
      });
      expect(pause.status, JSON.stringify(pause.body)).toBe(200);
      await runSweeps({ now: new Date(Date.now() + 14 * 86_400_000), tenantIds: [tenantId] });
      expect(await count()).toBe(expected + 7);

      // A stale edit is refused.
      const stale = await s.owner.patch(`/api/v1/recurring-jobs/${id}`, {
        title: 'Renamed',
        version: detail.body.data.version,
      });
      expect(stale.status).toBe(409);

      const log = await s.owner.get(`/api/v1/activity?entityType=service_plan&entityId=${id}`);
      expect(log.body.data.map((e: { action: string }) => e.action)).toEqual(
        expect.arrayContaining(['service_plan.created', 'service_plan.paused']),
      );
    });

    it('are for office roles: field staff can neither make nor list them', async () => {
      const s = await jobSetup();
      const res = await s.staff.post('/api/v1/recurring-jobs', {
        customerId: s.customerId,
        title: 'Nope',
        frequency: 'MONTHLY',
        dayOfMonth: 1,
        startTime: '08:00',
        durationMinutes: 60,
        startsOn: '2030-01-01',
      });
      expect(res.status).toBe(403);
      expect((await s.staff.get('/api/v1/recurring-jobs')).status).toBe(403);
    });
  });

  it('live updates tell the same company, and only it, that a job changed (spec §11)', async () => {
    const s = await jobSetup();
    const outsider = await jobSetup();
    const server = app.listen(0);
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    /** Signs in as this person on a fresh connection and reads their event stream. */
    const listen = async (email: string, password: string) => {
      const login = await client().post('/api/v1/auth/login', { email, password });
      expect(login.status, JSON.stringify(login.body)).toBe(200);
      const cookie = (login.headers['set-cookie'] as unknown as string[])
        .map((c) => c.split(';')[0])
        .join('; ');
      const stop = new AbortController();
      const res = await fetch(`${base}/api/v1/events`, {
        headers: { cookie },
        signal: stop.signal,
      });
      expect(res.status).toBe(200);
      let got = '';
      const reader = res.body!.getReader();
      void (async () => {
        try {
          for (;;) {
            const { value, done } = await reader.read();
            if (done) break;
            got += new TextDecoder().decode(value);
          }
        } catch {
          // stopped
        }
      })();
      return { text: () => got, stop: () => stop.abort() };
    };
    const until = async (check: () => boolean) => {
      for (let i = 0; i < 100 && !check(); i++) await new Promise((r) => setTimeout(r, 20));
      return check();
    };
    const office = await addMember(s.owner, 'dispatcher');
    const mine = await listen(office.email, 'galle fort lighthouse');
    const theirs = await listen(outsider.owner.input.email as string, GOOD_PASSWORD);
    try {
      expect(await until(() => mine.text().includes('retry:'))).toBe(true);
      expect(await until(() => theirs.text().includes('retry:'))).toBe(true);
      const job = await newJob(s, { assigneeIds: [s.staff.userId] });
      expect((await move(s.staff, job.id, 'ACCEPTED')).status).toBe(200);
      expect(await until(() => mine.text().includes(job.id))).toBe(true);
      expect(mine.text()).toContain('event: change');
      expect(theirs.text()).not.toContain(job.id);
    } finally {
      mine.stop();
      theirs.stop();
      server.closeAllConnections();
      server.close();
    }
  });

  it('industry starter templates add a job type with its checklist, once', async () => {
    const s = await jobSetup();
    const list = await s.owner.get('/api/v1/job-types/starters');
    expect(list.status).toBe(200);
    const ac = list.body.data.find((t: { key: string }) => t.key === 'ac_service');
    expect(ac).toMatchObject({ category: 'maintenance', added: false });

    const added = await s.owner.post('/api/v1/job-types/starters/ac_service', {});
    expect(added.status, JSON.stringify(added.body)).toBe(201);
    expect(added.body.data.name).toBe('Air conditioner service');
    expect(added.body.data.checklist).not.toBeNull();

    // A job of this type gets the checklist.
    const job = await newJob(s, { jobTypeId: added.body.data.id });
    const checklist = await s.owner.get(`/api/v1/jobs/${job.id}/checklist`);
    expect(checklist.status).toBe(200);
    expect(JSON.stringify(checklist.body.data)).toContain('Filters cleaned or replaced');

    expect((await s.owner.post('/api/v1/job-types/starters/ac_service', {})).status).toBe(409);
    const again = await s.owner.get('/api/v1/job-types/starters');
    expect(again.body.data.find((t: { key: string }) => t.key === 'ac_service').added).toBe(true);
    expect((await s.owner.post('/api/v1/job-types/starters/nope', {})).status).toBe(404);
    expect((await s.staff.post('/api/v1/job-types/starters/snag_fix', {})).status).toBe(403);
  });
});
