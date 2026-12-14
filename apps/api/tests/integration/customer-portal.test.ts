import { prisma, withTenant } from '@workproof/db';
import { afterAll, describe, expect, it } from 'vitest';
import { sentEmails } from '../../src/adapters/email/provider';
import { addMember, client, GOOD_PASSWORD, uniqueEmail } from '../helpers';
import { jobSetup, MON_0900, MON_1100, move, newJob, type Setup } from '../jobs-fixture';

/**
 * The customer portal (spec §5, F11) and staff time off (§6.5) over HTTP against
 * Postgres (DB_TESTS=1).
 */

function portalTokenFor(email: string) {
  const mail = [...sentEmails]
    .reverse()
    .find((m) => m.to === email && m.text.includes('/portal-invite/'));
  const token = mail?.text.match(/\/portal-invite\/([A-Za-z0-9_-]+)/)?.[1];
  if (!token) throw new Error(`no portal invitation for ${email}`);
  return token;
}

/** Invites a contact of the setup's customer and signs them in through the link. */
async function portalCustomer(s: Setup) {
  const email = uniqueEmail('customer');
  const inv = await s.owner.post(`/api/v1/customers/${s.customerId}/portal-accounts`, {
    email,
    name: 'Nimali Perera',
  });
  expect(inv.status, JSON.stringify(inv.body)).toBe(201);
  expect(inv.body.data).toMatchObject({ email, status: 'INVITED' });

  const c = client();
  const token = portalTokenFor(email);
  const look = await c.post('/api/v1/portal-invitations/lookup', { token });
  expect(look.status).toBe(200);
  expect(look.body.data).toMatchObject({ email, customerName: 'Lakeside Hotel' });

  const acc = await c.post('/api/v1/portal-invitations/accept', {
    token,
    name: 'Nimali Perera',
    password: GOOD_PASSWORD,
    acceptTerms: true,
  });
  expect(acc.status, JSON.stringify(acc.body)).toBe(200);
  expect(acc.body.data.membership).toBeNull();
  expect(acc.body.data.activeTenant).toBeNull();
  expect(acc.body.data.portal).toMatchObject({
    customerId: s.customerId,
    customerName: 'Lakeside Hotel',
  });
  return { c, email, accountId: inv.body.data.id as string, token };
}

describe.skipIf(process.env.DB_TESTS !== '1')('customer portal', () => {
  afterAll(() => prisma.$disconnect());

  it('a customer joins by invitation, sees only their own jobs and never company data', async () => {
    const s = await jobSetup();
    const mine = await newJob(s, { title: 'Lobby deep clean' });
    const draft = await newJob(s, { title: 'Draft visit' });
    const tenantId = (await s.owner.get('/api/v1/auth/me')).body.data.activeTenant.id as string;
    await withTenant(tenantId, (tx) =>
      tx.job.update({ where: { id: draft.id }, data: { status: 'DRAFT' } }),
    );

    // Another customer of the same company, and another company entirely.
    const other = await s.owner.post('/api/v1/customers', {
      customerType: 'BUSINESS',
      name: 'Hill Bakery',
    });
    const theirs = await newJob(
      { ...s, customerId: other.body.data.id, siteId: undefined as never },
      {
        siteId: undefined,
        title: 'Bakery visit',
      },
    );
    const s2 = await jobSetup();
    const foreign = await newJob(s2, { title: 'Other company job' });

    const { c, token } = await portalCustomer(s);

    // The link works once.
    expect(
      (
        await client().post('/api/v1/portal-invitations/accept', {
          token,
          password: GOOD_PASSWORD,
          acceptTerms: true,
        })
      ).status,
    ).toBe(404);

    const jobs = await c.get('/api/v1/portal/jobs');
    expect(jobs.status).toBe(200);
    const ids = jobs.body.data.map((j: { id: string }) => j.id);
    expect(ids).toContain(mine.id);
    expect(ids).not.toContain(draft.id);
    expect(ids).not.toContain(theirs.id);
    expect(ids).not.toContain(foreign.id);

    expect((await c.get(`/api/v1/portal/jobs/${mine.id}`)).status).toBe(200);
    expect((await c.get(`/api/v1/portal/jobs/${theirs.id}`)).status).toBe(404);
    expect((await c.get(`/api/v1/portal/jobs/${foreign.id}`)).status).toBe(404);
    expect((await c.get(`/api/v1/portal/jobs/${draft.id}`)).status).toBe(404);

    // Company endpoints are closed to customers.
    expect((await c.get('/api/v1/jobs')).status).toBe(403);
    expect((await c.get('/api/v1/customers')).status).toBe(403);
    expect((await c.get('/api/v1/customer-requests')).status).toBe(403);

    // Members are not customers.
    expect((await s.owner.get('/api/v1/portal/jobs')).status).toBe(403);

    const summary = await c.get('/api/v1/portal/summary');
    expect(summary.body.data).toMatchObject({ customer: 'Lakeside Hotel' });
    expect(summary.body.data.counts.openJobs).toBeGreaterThanOrEqual(1);

    // Signing in again lands in the portal.
    const again = client();
    const me = (await c.get('/api/v1/auth/me')).body.data;
    const login = await again.post('/api/v1/auth/login', {
      email: me.user.email,
      password: GOOD_PASSWORD,
    });
    expect(login.status).toBe(200);
    expect(login.body.data.portal).toMatchObject({ customerId: s.customerId });
  });

  it('a customer approves work in the portal; the emailed link then stops working', async () => {
    const s = await jobSetup();
    const { c, email } = await portalCustomer(s);
    await s.owner.patch(`/api/v1/customers/${s.customerId}`, { email });
    const job = await newJob(s, { assigneeIds: [s.staff.userId], approvalPolicy: 'CUSTOMER' });
    await move(s.staff, job.id, 'ACCEPTED');
    await move(s.staff, job.id, 'IN_PROGRESS');
    expect((await s.staff.post(`/api/v1/jobs/${job.id}/submit`, {})).status).toBe(200);

    const list = await c.get('/api/v1/portal/approvals');
    expect(list.status).toBe(200);
    expect(list.body.data).toHaveLength(1);
    const a = list.body.data[0];
    expect(a).toMatchObject({ status: 'PENDING', requestVersion: 1 });

    const view = await c.get(`/api/v1/portal/approvals/${a.id}`);
    expect(view.status).toBe(200);
    expect(view.body.data.summary.jobNumber).toBe(job.number);

    // A rejection needs a reason.
    expect(
      (
        await c.post(`/api/v1/portal/approvals/${a.id}/decision`, {
          decision: 'rejected',
          requestVersion: 1,
        })
      ).status,
    ).toBe(400);

    const ok = await c.post(`/api/v1/portal/approvals/${a.id}/decision`, {
      decision: 'approved',
      requestVersion: 1,
    });
    expect(ok.status, JSON.stringify(ok.body)).toBe(200);
    expect(ok.body.data).toMatchObject({ status: 'APPROVED', decidedByName: 'Nimali Perera' });
    expect((await s.owner.get(`/api/v1/jobs/${job.id}`)).body.data.status).toBe('COMPLETED');

    const linkMail = [...sentEmails]
      .reverse()
      .find((m) => m.to === email && m.text.includes('/approve/'));
    const linkToken = linkMail?.text.match(/\/approve\/([A-Za-z0-9_-]+)/)?.[1];
    expect(linkToken).toBeTruthy();
    expect((await client().get(`/api/v1/approvals/link/${linkToken}`)).status).toBe(404);

    // Deciding twice is refused.
    expect(
      (
        await c.post(`/api/v1/portal/approvals/${a.id}/decision`, {
          decision: 'approved',
          requestVersion: 1,
        })
      ).status,
    ).toBe(409);
  });

  it('quotes, invoices and payments: only sent documents show, and the customer answers a quote', async () => {
    const s = await jobSetup();
    const { c } = await portalCustomer(s);
    const line = { description: 'Window cleaning', quantity: '2', unitPrice: '1500' };
    const draftQuote = await s.owner.post('/api/v1/quotes', {
      customerId: s.customerId,
      lines: [line],
    });
    expect(draftQuote.status, JSON.stringify(draftQuote.body)).toBe(201);
    const sent = await s.owner.post('/api/v1/quotes', { customerId: s.customerId, lines: [line] });
    expect((await s.owner.post(`/api/v1/quotes/${sent.body.data.id}/send`, {})).status).toBe(200);

    const quotes = (await c.get('/api/v1/portal/quotes')).body.data;
    expect(quotes.map((q: { id: string }) => q.id)).toEqual([sent.body.data.id]);
    expect(quotes[0]).toMatchObject({ status: 'SENT', total: '3000.00' });

    expect(
      (await c.post(`/api/v1/portal/quotes/${draftQuote.body.data.id}/accept`, {})).status,
    ).toBe(404);
    const acc = await c.post(`/api/v1/portal/quotes/${sent.body.data.id}/accept`, {
      note: 'Please start next week',
    });
    expect(acc.status, JSON.stringify(acc.body)).toBe(200);
    expect(acc.body.data.status).toBe('ACCEPTED');
    expect((await s.owner.get(`/api/v1/quotes/${sent.body.data.id}`)).body.data.status).toBe(
      'ACCEPTED',
    );
    expect((await c.post(`/api/v1/portal/quotes/${sent.body.data.id}/reject`, {})).status).toBe(
      409,
    );

    const inv = await s.owner.post('/api/v1/invoices', { customerId: s.customerId, lines: [line] });
    expect(inv.status, JSON.stringify(inv.body)).toBe(201);
    expect((await c.get('/api/v1/portal/invoices')).body.data).toHaveLength(0);
    const issued = await s.owner.post(`/api/v1/invoices/${inv.body.data.id}/issue`, {});
    expect(issued.status, JSON.stringify(issued.body)).toBe(200);
    const pay = await s.owner.post(`/api/v1/invoices/${inv.body.data.id}/payments`, {
      amount: '1000',
      method: 'CASH',
      paidAt: new Date().toISOString(),
    });
    expect(pay.status, JSON.stringify(pay.body)).toBe(201);

    const invoices = (await c.get('/api/v1/portal/invoices')).body.data;
    expect(invoices).toHaveLength(1);
    expect(invoices[0]).toMatchObject({ balanceDue: '2000.00', amountPaid: '1000.00' });
    const payments = (await c.get('/api/v1/portal/payments')).body.data;
    expect(payments).toEqual([expect.objectContaining({ amount: '1000.00', method: 'CASH' })]);
  });

  it('requests reach the company, who reply; turning access off signs the customer out of the portal', async () => {
    const s = await jobSetup();
    const { c, email, accountId } = await portalCustomer(s);

    const bad = await c.post('/api/v1/portal/requests', {
      kind: 'SERVICE',
      subject: 'AC leaking',
      details: 'Water under the unit',
      siteId: '00000000-0000-4000-8000-000000000000',
    });
    expect(bad.status).toBe(400);

    const req = await c.post('/api/v1/portal/requests', {
      kind: 'SERVICE',
      subject: 'AC leaking',
      details: 'Water under the unit in room 12',
      siteId: s.siteId,
      preferredDate: '2030-01-09',
    });
    expect(req.status, JSON.stringify(req.body)).toBe(201);
    expect(req.body.data).toMatchObject({ status: 'OPEN', preferredDate: '2030-01-09' });

    // The owner is told, in the app.
    const me = (await s.owner.get('/api/v1/auth/me')).body.data;
    const note = await withTenant(me.activeTenant.id, (tx) =>
      tx.notification.findFirst({
        where: { userId: me.user.id, eventType: 'customer.request_received' },
      }),
    );
    expect(note).not.toBeNull();

    const list = await s.owner.get('/api/v1/customer-requests?status=OPEN');
    expect(list.status).toBe(200);
    expect(list.body.data).toEqual([
      expect.objectContaining({
        id: req.body.data.id,
        site: 'Main building',
        customer: expect.objectContaining({ name: 'Lakeside Hotel' }),
      }),
    ]);

    // Declining needs a reason; a reply is emailed and shown to the customer.
    expect(
      (await s.owner.patch(`/api/v1/customer-requests/${req.body.data.id}`, { status: 'DECLINED' }))
        .status,
    ).toBe(400);
    const reply = await s.owner.patch(`/api/v1/customer-requests/${req.body.data.id}`, {
      status: 'CLOSED',
      response: 'Booked for Thursday morning.',
    });
    expect(reply.status, JSON.stringify(reply.body)).toBe(200);
    expect(sentEmails.some((m) => m.to === email && m.text.includes('Booked for Thursday'))).toBe(
      true,
    );
    const mine = (await c.get('/api/v1/portal/requests')).body.data;
    expect(mine[0]).toMatchObject({ status: 'CLOSED', response: 'Booked for Thursday morning.' });

    // Field staff cannot see or manage portal access.
    expect((await s.staff.get(`/api/v1/customers/${s.customerId}/portal-accounts`)).status).toBe(
      403,
    );

    const off = await s.owner.post(
      `/api/v1/customers/${s.customerId}/portal-accounts/${accountId}/disable`,
      {},
    );
    expect(off.status).toBe(200);
    expect((await c.get('/api/v1/portal/jobs')).status).toBe(403);

    // The same address can be invited again; a team member's address cannot.
    expect(
      (
        await s.owner.post(`/api/v1/customers/${s.customerId}/portal-accounts`, {
          email,
          name: 'Nimali Perera',
        })
      ).status,
    ).toBe(201);
    const staffEmail = (await s.staff.get('/api/v1/auth/me')).body.data.user.email;
    const member = await s.owner.post(`/api/v1/customers/${s.customerId}/portal-accounts`, {
      email: staffEmail,
      name: 'Staff',
    });
    expect(member.status).toBe(409);
  });

  it('time off shows as a clash when scheduling, and only managers can add it (spec §6.5)', async () => {
    const s = await jobSetup();
    const other = await addMember(s.owner, 'field_staff');
    const add = await s.owner.post('/api/v1/scheduling/time-off', {
      userId: s.staff.userId,
      startsOn: '2030-01-06',
      endsOn: '2030-01-08',
      reason: 'Annual leave',
    });
    expect(add.status, JSON.stringify(add.body)).toBe(201);

    expect(
      (
        await s.owner.post('/api/v1/scheduling/time-off', {
          userId: s.staff.userId,
          startsOn: '2030-01-09',
          endsOn: '2030-01-08',
        })
      ).status,
    ).toBe(400);
    expect(
      (
        await s.staff.post('/api/v1/scheduling/time-off', {
          userId: s.staff.userId,
          startsOn: '2030-02-01',
          endsOn: '2030-02-01',
        })
      ).status,
    ).toBe(403);

    const check = await s.owner.post('/api/v1/scheduling/check', {
      userIds: [s.staff.userId, other.userId],
      scheduledStart: MON_0900,
      scheduledEnd: MON_1100,
    });
    expect(check.status).toBe(200);
    expect(check.body.data.onLeave).toEqual([
      expect.objectContaining({
        userId: s.staff.userId,
        startsOn: '2030-01-06',
        endsOn: '2030-01-08',
      }),
    ]);

    // Assigning someone on leave needs a reason, like any other clash.
    const refused = await s.owner.post('/api/v1/jobs', {
      customerId: s.customerId,
      title: 'Visit during leave',
      scheduledStart: MON_0900,
      scheduledEnd: MON_1100,
      assigneeIds: [s.staff.userId],
    });
    expect(refused.status).toBe(409);
    expect(refused.body.error.details).toEqual(
      expect.arrayContaining([expect.objectContaining({ issue: 'on_leave' })]),
    );

    const list = await s.owner.get('/api/v1/scheduling/time-off?from=2030-01-01&to=2030-01-31');
    expect(list.body.data).toHaveLength(1);
    expect(
      (
        await s.owner.agent
          .delete(`/api/v1/scheduling/time-off/${add.body.data.id}`)
          .set('Origin', 'http://localhost:3000')
      ).status,
    ).toBe(200);
    const after = await s.owner.post('/api/v1/scheduling/check', {
      userIds: [s.staff.userId],
      scheduledStart: MON_0900,
      scheduledEnd: MON_1100,
    });
    expect(after.body.data.onLeave).toEqual([]);
  });
});
