import { prisma } from '@workproof/db';
import { afterAll, describe, expect, it } from 'vitest';
import { sentEmails } from '../../src/adapters/email/provider';
import { runSweeps } from '../../src/modules/notifications/sweep';
import { addMember } from '../helpers';
import { jobSetup, move, newJob } from '../jobs-fixture';

type Note = {
  id: string;
  eventType: string;
  read: boolean;
  payload: { jobId: string; reason?: string };
};

/** F9 notifications over HTTP against Postgres (DB_TESTS=1). */
describe.skipIf(process.env.DB_TESTS !== '1')('F9 notifications', () => {
  afterAll(() => prisma.$disconnect());

  const inbox = async (c: { get: (u: string) => Promise<{ body: { data: Note[] } }> }) =>
    (await c.get('/api/v1/notifications')).body.data;

  it('job assigned: the assignee gets an in-app message and an email', async () => {
    const s = await jobSetup();
    const job = await newJob(s, { assigneeIds: [s.staff.userId] });
    const mine = await inbox(s.staff);
    expect(mine).toHaveLength(1);
    expect(mine[0]).toMatchObject({
      eventType: 'job.assigned',
      read: false,
      payload: { jobId: job.id },
    });
    const mail = sentEmails.find((m) => m.to === s.staff.email && m.subject.includes(job.number));
    expect(mail?.text).toContain(`/staff/jobs/${job.id}`);
    // The owner did it, so the owner is not told about their own action.
    expect(await inbox(s.owner)).toHaveLength(0);
    expect((await s.staff.get('/api/v1/notifications/unread-count')).body.data.count).toBe(1);
  });

  it('work submitted and problems reported reach supervisors; rework reaches the assignee', async () => {
    const s = await jobSetup();
    const supervisor = await addMember(s.owner, 'supervisor');
    const job = await newJob(s, { assigneeIds: [s.staff.userId], approvalPolicy: 'SUPERVISOR' });
    await s.staff.post(`/api/v1/jobs/${job.id}/comments`, {
      body: 'Water leak in lobby',
      kind: 'ISSUE',
    });
    await move(s.staff, job.id, 'ACCEPTED');
    await move(s.staff, job.id, 'IN_PROGRESS');
    await move(s.staff, job.id, 'SUBMITTED');
    const events = (await inbox(supervisor)).map((n) => n.eventType).sort();
    expect(events).toEqual(['approval.requested', 'job.issue_reported', 'job.submitted']);
    expect(
      sentEmails.some((m) => m.to === supervisor.email && m.text.includes('Water leak in lobby')),
    ).toBe(true);

    await move(supervisor, job.id, 'REWORK_REQUIRED', { reason: 'Corners missed' });
    const rework = (await inbox(s.staff)).find((n) => n.eventType === 'job.rework_required');
    expect(rework?.payload.reason).toBe('Corners missed');
  });

  it('rescheduling tells the assignees', async () => {
    const s = await jobSetup();
    const job = await newJob(s, { assigneeIds: [s.staff.userId] });
    await s.owner.patch(`/api/v1/jobs/${job.id}`, {
      scheduledStart: '2030-01-08T03:30:00.000Z',
      scheduledEnd: '2030-01-08T05:30:00.000Z',
    });
    expect((await inbox(s.staff)).map((n) => n.eventType)).toContain('job.schedule_changed');
  });

  it('people choose their channels; switching email off stops the email but not the in-app message', async () => {
    const s = await jobSetup();
    const prefs = await s.staff.put('/api/v1/notifications/preferences', {
      preferences: [{ eventType: 'job.assigned', channel: 'EMAIL', enabled: false }],
    });
    expect(prefs.status).toBe(200);
    const assigned = prefs.body.data.find(
      (p: { eventType: string }) => p.eventType === 'job.assigned',
    );
    expect(assigned.channels).toEqual([
      { channel: 'IN_APP', enabled: true },
      { channel: 'EMAIL', enabled: false },
      { channel: 'PUSH', enabled: true },
    ]);
    const before = sentEmails.length;
    const job = await newJob(s, { assigneeIds: [s.staff.userId] });
    expect(sentEmails.slice(before).some((m) => m.to === s.staff.email)).toBe(false);
    expect((await inbox(s.staff))[0]?.payload.jobId).toBe(job.id);
    // Bad event names are refused.
    expect(
      (
        await s.staff.put('/api/v1/notifications/preferences', {
          preferences: [{ eventType: 'job.anything', channel: 'EMAIL', enabled: false }],
        })
      ).status,
    ).toBe(400);
  });

  it('marks messages read, one or all, and nobody can touch anyone else’s', async () => {
    const s = await jobSetup();
    await newJob(s, { assigneeIds: [s.staff.userId] });
    await newJob(s, {
      assigneeIds: [s.staff.userId],
      scheduledStart: '2030-01-07T06:30:00.000Z',
      scheduledEnd: '2030-01-07T08:30:00.000Z',
    });
    const [first] = await inbox(s.staff);
    expect((await s.owner.post(`/api/v1/notifications/${first!.id}/read`)).status).toBe(404);
    expect((await s.staff.post(`/api/v1/notifications/${first!.id}/read`)).status).toBe(204);
    expect((await s.staff.get('/api/v1/notifications?unread=true')).body.data).toHaveLength(1);
    expect((await s.staff.post('/api/v1/notifications/read-all')).body.data.marked).toBe(1);
    expect((await s.staff.get('/api/v1/notifications/unread-count')).body.data.count).toBe(0);
  });

  it('overdue jobs notify the assignee and managers once', async () => {
    const s = await jobSetup();
    const past = await s.owner.post('/api/v1/jobs', {
      customerId: s.customerId,
      title: 'Yesterday’s clean',
      scheduledStart: '2026-01-05T03:30:00.000Z',
      scheduledEnd: '2026-01-05T05:30:00.000Z',
      assigneeIds: [s.staff.userId],
    });
    expect(past.status).toBe(201);
    expect(past.body.data.overdue).toBe(true);
    const tenantId = (await s.owner.get('/api/v1/auth/me')).body.data.activeTenant.id;
    await runSweeps({ tenantIds: [tenantId] });
    await runSweeps({ tenantIds: [tenantId] });
    const forStaff = (await inbox(s.staff)).filter((n) => n.eventType === 'job.overdue');
    const forOwner = (await inbox(s.owner)).filter((n) => n.eventType === 'job.overdue');
    expect(forStaff).toHaveLength(1);
    expect(forOwner).toHaveLength(1);
  });
});
