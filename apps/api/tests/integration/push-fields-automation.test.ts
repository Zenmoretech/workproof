import { prisma, withTenant } from '@workproof/db';
import { afterAll, describe, expect, it } from 'vitest';
import { sentEmails } from '../../src/adapters/email/provider';
import { sentPushes } from '../../src/adapters/push/provider';
import { runAutomations } from '../../src/modules/automation/automation.engine';
import { ORIGIN } from '../helpers';
import { jobSetup, move, newJob, type Setup } from '../jobs-fixture';

/**
 * Push alerts (spec §17), custom fields (§9) and workflow automation rules (§17,
 * Release 1.2) over HTTP against Postgres (DB_TESTS=1).
 */

const del = (c: Pick<Setup['owner'], 'agent'>, url: string, body?: object) =>
  c.agent.delete(url).set('Origin', ORIGIN).send(body);

async function tenantOf(s: Setup) {
  return (await s.owner.get('/api/v1/auth/me')).body.data.activeTenant.id as string;
}

const device = (label: string) => ({
  endpoint: `https://push.example.com/${label}-${Math.random().toString(36).slice(2)}`,
  keys: {
    p256dh:
      'BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7DkM',
    auth: 'tBHItJI5svbpez7KI4CCXg',
  },
});

describe.skipIf(process.env.DB_TESTS !== '1')('push, custom fields and automation', () => {
  afterAll(() => prisma.$disconnect());

  it('sends push alerts only to people who switched them on, and forgets dead devices', async () => {
    const s = await jobSetup();
    const settings = await s.staff.get('/api/v1/notifications/push');
    expect(settings.status).toBe(200);
    expect(settings.body.data).toMatchObject({ enabled: true, devices: 0 });

    // Without a device, no push notification is even queued.
    const before = await newJob(s, {
      assigneeIds: [s.staff.userId],
      overrideReason: 'Back to back',
      title: 'No device yet',
    });
    const tenantId = await tenantOf(s);
    const queued = await withTenant(tenantId, (tx) =>
      tx.notification.count({ where: { channel: 'PUSH', userId: s.staff.userId } }),
    );
    expect(queued).toBe(0);
    expect(before.id).toBeTruthy();

    const phone = device('phone');
    const sub = await s.staff.post('/api/v1/notifications/push/subscriptions', phone);
    expect(sub.status, JSON.stringify(sub.body)).toBe(200);
    expect(sub.body.data.devices).toBe(1);
    // Plain http push addresses are refused.
    const bad = await s.staff.post('/api/v1/notifications/push/subscriptions', {
      ...phone,
      endpoint: 'http://push.example.com/x',
    });
    expect(bad.status).toBe(400);
    // So are addresses that are not a browser push service (no calls to internal hosts).
    const internal = await s.staff.post('/api/v1/notifications/push/subscriptions', {
      ...phone,
      endpoint: 'https://169.254.169.254/latest/meta-data',
    });
    expect(internal.status).toBe(400);

    const sentBefore = sentPushes.length;
    const job = await newJob(s, {
      assigneeIds: [s.staff.userId],
      overrideReason: 'Back to back',
      title: 'Pump check',
    });
    const mine = sentPushes.slice(sentBefore).filter((p) => p.target.endpoint === phone.endpoint);
    expect(mine).toHaveLength(1);
    expect(mine[0]!.message.title).toContain('Pump check');
    expect(mine[0]!.message.url).toBe(`/go/job/${job.id}`);

    // A device the push service no longer knows is removed on the next alert.
    const dead = device('gone');
    await s.staff.post('/api/v1/notifications/push/subscriptions', dead);
    await newJob(s, {
      assigneeIds: [s.staff.userId],
      overrideReason: 'Back to back',
      title: 'Second job',
    });
    expect(await prisma.pushSubscription.count({ where: { endpoint: dead.endpoint } })).toBe(0);
    expect(await prisma.pushSubscription.count({ where: { endpoint: phone.endpoint } })).toBe(1);

    const test = await s.staff.post('/api/v1/notifications/push/test');
    expect(test.body.data).toMatchObject({ devices: 1, sent: 1 });

    // Switching push off for an event stops it.
    await s.staff.put('/api/v1/notifications/preferences', {
      preferences: [{ eventType: 'job.assigned', channel: 'PUSH', enabled: false }],
    });
    const quiet = sentPushes.length;
    await newJob(s, {
      assigneeIds: [s.staff.userId],
      overrideReason: 'Back to back',
      title: 'Quiet job',
    });
    expect(sentPushes.length).toBe(quiet);

    // Someone else cannot remove my device; I can.
    await del(s.owner, '/api/v1/notifications/push/subscriptions', { endpoint: phone.endpoint });
    expect(await prisma.pushSubscription.count({ where: { endpoint: phone.endpoint } })).toBe(1);
    const off = await del(s.staff, '/api/v1/notifications/push/subscriptions', {
      endpoint: phone.endpoint,
    });
    expect(off.body.data.devices).toBe(0);
  });

  it('custom fields: settings people define them, forms must answer them correctly', async () => {
    const s = await jobSetup();
    const meter = await s.owner.post('/api/v1/custom-fields', {
      entity: 'JOB',
      label: 'Meter reading (kWh)',
      fieldType: 'NUMBER',
      required: true,
    });
    expect(meter.status, JSON.stringify(meter.body)).toBe(201);
    expect(meter.body.data.key).toBe('meter_reading_kwh');
    const tier = await s.owner.post('/api/v1/custom-fields', {
      entity: 'CUSTOMER',
      label: 'Account tier',
      fieldType: 'SELECT',
      options: ['Gold', 'Silver'],
    });
    expect(tier.status).toBe(201);
    // A select field needs choices; staff cannot add fields.
    expect(
      (
        await s.owner.post('/api/v1/custom-fields', {
          entity: 'JOB',
          label: 'Empty choice',
          fieldType: 'SELECT',
        })
      ).status,
    ).toBe(400);
    expect(
      (
        await s.staff.post('/api/v1/custom-fields', {
          entity: 'JOB',
          label: 'Sneaky',
          fieldType: 'TEXT',
        })
      ).status,
    ).toBe(403);
    // Everyone in the company can read the list (forms need it).
    const seen = await s.staff.get('/api/v1/custom-fields?entity=JOB');
    expect(seen.body.data.map((f: { key: string }) => f.key)).toEqual(['meter_reading_kwh']);

    // The required field must be answered, with the right type.
    const missing = await s.owner.post('/api/v1/jobs', {
      customerId: s.customerId,
      title: 'Solar service',
    });
    expect(missing.status).toBe(400);
    expect(missing.body.error.details).toContainEqual({
      field: 'customFields.meter_reading_kwh',
      issue: 'required',
    });
    const wrong = await s.owner.post('/api/v1/jobs', {
      customerId: s.customerId,
      title: 'Solar service',
      customFields: { meter_reading_kwh: 'lots', unknown_thing: 1 },
    });
    expect(wrong.status).toBe(400);
    expect(wrong.body.error.details).toEqual(
      expect.arrayContaining([
        { field: 'customFields.meter_reading_kwh', issue: 'not_number' },
        { field: 'customFields.unknown_thing', issue: 'unknown_field' },
      ]),
    );
    const job = await newJob(s, { customFields: { meter_reading_kwh: 1520.5 } });
    expect(job.customFields).toEqual({ meter_reading_kwh: 1520.5 });
    const edited = await s.owner.patch(`/api/v1/jobs/${job.id}`, {
      customFields: { meter_reading_kwh: 1600 },
    });
    expect(edited.status, JSON.stringify(edited.body)).toBe(200);
    expect((await s.owner.get(`/api/v1/jobs/${job.id}`)).body.data.customFields).toEqual({
      meter_reading_kwh: 1600,
    });

    // Customers: a choice must be one of the options.
    const badTier = await s.owner.patch(`/api/v1/customers/${s.customerId}`, {
      customFields: { account_tier: 'Bronze' },
    });
    expect(badTier.status).toBe(400);
    const goodTier = await s.owner.patch(`/api/v1/customers/${s.customerId}`, {
      customFields: { account_tier: 'Gold' },
    });
    expect(goodTier.status).toBe(200);
    expect(goodTier.body.data.customFields).toEqual({ account_tier: 'Gold' });

    // Archived fields leave forms; their old answers stay on the record.
    const archived = await s.owner.patch(`/api/v1/custom-fields/${meter.body.data.id}`, {
      archived: true,
    });
    expect(archived.body.data.archived).toBe(true);
    await newJob(s, { title: 'No meter needed now' });
    expect((await s.owner.get(`/api/v1/jobs/${job.id}`)).body.data.customFields).toEqual({
      meter_reading_kwh: 1600,
    });
  });

  it('automation: rules run once per event, follow conditions, never loop, and can be dry-run', async () => {
    const s = await jobSetup();
    const tenantId = await tenantOf(s);
    const ownerId = (await s.owner.get('/api/v1/auth/me')).body.data.user.id as string;
    await s.owner.patch(`/api/v1/customers/${s.customerId}`, { email: 'frontdesk@lakeside.lk' });

    // Staff cannot see or make rules.
    expect((await s.staff.get('/api/v1/automations')).status).toBe(403);

    const rule = await s.owner.post('/api/v1/automations', {
      name: 'Urgent work gets a safety check',
      trigger: 'job.created',
      conditions: [{ field: 'title', operator: 'contains', value: 'leak' }],
      actions: [
        { type: 'set_priority', priority: 'URGENT' },
        { type: 'add_task', title: 'Shut off the water main', required: true },
        {
          type: 'notify',
          to: 'managers',
          message: 'Urgent leak at {{customer.name}}: {{job.number}}',
        },
        {
          type: 'email_customer',
          subject: 'We are on our way: {{job.number}}',
          message: 'Hello {{customer.name}}, a team is booked for your leak.',
        },
      ],
    });
    expect(rule.status, JSON.stringify(rule.body)).toBe(201);
    const ruleId = rule.body.data.id as string;

    // A job-only action is refused for a customer trigger.
    const misfit = await s.owner.post('/api/v1/automations', {
      name: 'Wrong',
      trigger: 'customer.created',
      actions: [{ type: 'set_priority', priority: 'HIGH' }],
    });
    expect(misfit.status).toBe(400);

    // Dry run: says what would happen, changes nothing.
    const leak = await newJob(s, { title: 'Kitchen leak' });
    await runAutomations({ tenantIds: ['00000000-0000-0000-0000-000000000000'] });
    const dry = await s.owner.post('/api/v1/automations/test', {
      rule: {
        name: 'Try',
        trigger: 'job.created',
        conditions: [{ field: 'title', operator: 'contains', value: 'leak' }],
        actions: [{ type: 'notify', to: 'managers', message: 'Hi {{job.title}}' }],
      },
      entityId: leak.id,
    });
    expect(dry.status, JSON.stringify(dry.body)).toBe(200);
    expect(dry.body.data.matched).toBe(true);
    expect(dry.body.data.actions[0].description).toContain('Hi Kitchen leak');
    expect(dry.body.data.actions[0].recipients).toBeGreaterThan(0);

    const plain = await newJob(s, { title: 'Window cleaning' });
    const emailsBefore = sentEmails.length;
    await runAutomations({ tenantIds: [tenantId] });

    const after = (await s.owner.get(`/api/v1/jobs/${leak.id}`)).body.data;
    expect(after.priority).toBe('URGENT');
    expect(after.tasks.map((t: { title: string }) => t.title)).toContain('Shut off the water main');
    const untouched = (await s.owner.get(`/api/v1/jobs/${plain.id}`)).body.data;
    expect(untouched.priority).toBe('NORMAL');

    const mail = sentEmails.slice(emailsBefore).find((m) => m.to === 'frontdesk@lakeside.lk');
    expect(mail?.subject).toBe(`We are on our way: ${leak.number}`);
    expect(mail?.text).toContain('Hello Lakeside Hotel');

    const notices = await withTenant(tenantId, (tx) =>
      tx.notification.findMany({
        where: { eventType: 'automation.notice', userId: ownerId, channel: 'IN_APP' },
      }),
    );
    expect(notices).toHaveLength(1);
    expect((notices[0]!.payload as { reason: string }).reason).toBe(
      `Urgent leak at Lakeside Hotel: ${leak.number}`,
    );

    // History: one success, one "conditions not met". Running again repeats nothing.
    await runAutomations({ tenantIds: [tenantId] });
    const runs = (await s.owner.get(`/api/v1/automations/${ruleId}/runs`)).body.data;
    expect(runs.map((r: { status: string }) => r.status).sort()).toEqual(['SKIPPED', 'SUCCEEDED']);
    const tasks = (await s.owner.get(`/api/v1/jobs/${leak.id}`)).body.data.tasks;
    expect(
      tasks.filter((t: { title: string }) => t.title === 'Shut off the water main'),
    ).toHaveLength(1);

    // The rule's own changes (a task added, priority set) start no further rules.
    const pending = await prisma.outboxEvent.count({ where: { tenantId, processedAt: null } });
    expect(pending).toBe(0);

    // Paused rules do nothing; their events are not even queued.
    const paused = await s.owner.patch(`/api/v1/automations/${ruleId}`, { enabled: false });
    expect(paused.body.data.enabled).toBe(false);
    const quiet = await newJob(s, { title: 'Bathroom leak' });
    await runAutomations({ tenantIds: [tenantId] });
    expect((await s.owner.get(`/api/v1/jobs/${quiet.id}`)).body.data.priority).toBe('NORMAL');

    // Another company never sees the rule.
    const other = await jobSetup();
    expect((await other.owner.get(`/api/v1/automations/${ruleId}`)).status).toBe(404);

    expect((await del(s.owner, `/api/v1/automations/${ruleId}`)).status).toBe(200);
    expect((await s.owner.get('/api/v1/automations')).body.data).toHaveLength(0);
  });

  it('automation: a failed action is retried later without repeating the ones that worked', async () => {
    const s = await jobSetup();
    const tenantId = await tenantOf(s);
    const rule = await s.owner.post('/api/v1/automations', {
      name: 'Submitted work',
      trigger: 'job.submitted',
      actions: [
        { type: 'add_task', title: 'Office review' },
        { type: 'notify', to: 'managers', message: 'Work submitted' },
      ],
    });
    expect(rule.status).toBe(201);
    const job = await newJob(s, { assigneeIds: [s.staff.userId] });
    for (const to of ['ACCEPTED', 'IN_PROGRESS']) {
      expect((await move(s.staff, job.id, to)).status).toBe(200);
    }
    const sub = await move(s.staff, job.id, 'SUBMITTED', { overrideReason: 'Testing automation' });
    expect(sub.status, JSON.stringify(sub.body)).toBe(200);

    await runAutomations({ tenantIds: [tenantId] });
    const [run] = (await s.owner.get(`/api/v1/automations/${rule.body.data.id}/runs`)).body.data;
    expect(run.status).toBe('SUCCEEDED');

    // Pretend the second action failed after the first worked, as a provider outage would.
    await withTenant(tenantId, (tx) =>
      tx.automationRun.update({
        where: { id: run.id },
        data: {
          status: 'FAILED',
          attempts: 1,
          nextAttemptAt: new Date(Date.now() - 1000),
          results: [{ index: 0, type: 'add_task', ok: true, detail: 'Task added' }],
        },
      }),
    );
    await runAutomations({ tenantIds: [tenantId] });
    const [retried] = (await s.owner.get(`/api/v1/automations/${rule.body.data.id}/runs`)).body
      .data;
    expect(retried.status).toBe('SUCCEEDED');
    expect(retried.attempts).toBe(2);
    const tasks = (await s.owner.get(`/api/v1/jobs/${job.id}`)).body.data.tasks;
    expect(tasks.filter((t: { title: string }) => t.title === 'Office review')).toHaveLength(1);
  });
});
