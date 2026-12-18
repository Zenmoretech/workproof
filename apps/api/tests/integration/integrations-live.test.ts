import { prisma, withTenant } from '@workproof/db';
import request from 'supertest';
import { afterAll, afterEach, describe, expect, it } from 'vitest';
import { sentEmails } from '../../src/adapters/email/provider';
import { setProviderFetch } from '../../src/adapters/http';
import { signNotice } from '../../src/adapters/payments/payhere';
import { signStripe } from '../../src/adapters/payments/stripe';
import { app, ORIGIN } from '../helpers';
import { jobSetup, newJob, type Setup } from '../jobs-fixture';

/**
 * Integrations (spec F14) against fake providers: SMS and WhatsApp texts to
 * customers, card payments (Stripe, PayHere), Google geocoding, personal
 * calendar feeds and the accounting export. DB_TESTS=1.
 */

interface Call {
  url: URL;
  method: string;
  headers: Record<string, string>;
  body: string;
}

/** A fake of every provider: records each call and answers like the real one. */
function fakeProviders(overrides: Partial<Record<string, (c: Call) => Response>> = {}) {
  const calls: Call[] = [];
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), {
      status,
      headers: { 'Content-Type': 'application/json' },
    });
  setProviderFetch(async (url, init) => {
    const c: Call = {
      url: new URL(url),
      method: init.method ?? 'GET',
      headers: Object.fromEntries(new Headers(init.headers).entries()),
      body: String(init.body ?? ''),
    };
    calls.push(c);
    const custom = overrides[c.url.host];
    if (custom) return custom(c);
    switch (c.url.host) {
      case 'app.notify.lk':
        return json({ status: 'success', data: 'Sent' });
      case 'api.twilio.com':
        return json({ sid: 'SM123' }, 201);
      case 'graph.facebook.com':
        return json({ messages: [{ id: 'wamid.1' }] });
      case 'maps.googleapis.com':
        return json({
          status: 'OK',
          results: [{ geometry: { location: { lat: 7.2905715, lng: 80.6337262 } } }],
        });
      case 'api.stripe.com':
        return c.url.pathname === '/v1/balance'
          ? json({ object: 'balance' })
          : json({ id: 'cs_test_1', url: 'https://checkout.stripe.com/c/pay/cs_test_1' });
      default:
        return json({ error: 'unknown host' }, 404);
    }
  });
  return calls;
}

async function tenantOf(s: Setup) {
  return (await s.owner.get('/api/v1/auth/me')).body.data.activeTenant.id as string;
}

const LINES = [{ description: 'Pump service', quantity: '2', unitPrice: '1500', taxRate: '18' }];

async function issuedInvoice(s: Setup) {
  const inv = await s.owner.post('/api/v1/invoices', {
    customerId: s.customerId,
    lines: LINES,
    currency: 'LKR',
  });
  expect(inv.status, JSON.stringify(inv.body)).toBe(201);
  const issued = await s.owner.post(`/api/v1/invoices/${inv.body.data.id}/issue`, {
    dueAt: '2030-02-01',
  });
  expect(issued.status, JSON.stringify(issued.body)).toBe(200);
  return issued.body.data as { id: string; number: string; total: string };
}

const connect = (s: Setup, provider: string, values: Record<string, string>) =>
  s.owner.put(`/api/v1/integrations/${provider}`, { values });

const tokenFrom = (text: string) => /\/pay\/([A-Za-z0-9_-]{96})/.exec(text)?.[1];

describe.skipIf(process.env.DB_TESTS !== '1')('integrations with fake providers', () => {
  afterEach(() => setProviderFetch(null));
  afterAll(() => prisma.$disconnect());

  it('texts customers who prefer SMS or WhatsApp, and shows a failing provider to the admins', async () => {
    const s = await jobSetup();
    const calls = fakeProviders();
    // Not connected: nothing is sent.
    await s.owner.patch(`/api/v1/customers/${s.customerId}`, {
      phone: '077 123 4567',
      preferredChannel: 'SMS',
    });
    await issuedInvoice(s);
    expect(calls).toHaveLength(0);

    // A missing required setting, or a value not on the list, is refused.
    expect((await connect(s, 'sms', { service: 'notifylk', apiKey: 'k' })).status).toBe(400);
    expect(
      (
        await connect(s, 'sms', {
          service: 'carrier-pigeon',
          accountId: '1',
          senderId: 'WP',
          apiKey: 'k',
        })
      ).status,
    ).toBe(400);
    const ok = await connect(s, 'sms', {
      service: 'notifylk',
      accountId: '9911',
      senderId: 'LakeClean',
      apiKey: 'notify-secret-key',
    });
    expect(ok.status, JSON.stringify(ok.body)).toBe(200);
    const sms = ok.body.data.find((i: { provider: string }) => i.provider === 'sms');
    expect(sms.fields[0]).toMatchObject({ key: 'service', choices: ['notifylk', 'twilio'] });
    expect(JSON.stringify(ok.body)).not.toContain('notify-secret-key');

    const invoice = await issuedInvoice(s);
    const sent = calls.filter((c) => c.url.host === 'app.notify.lk');
    expect(sent).toHaveLength(1);
    const form = new URLSearchParams(sent[0]!.body);
    expect(form.get('to')).toBe('94771234567');
    expect(form.get('sender_id')).toBe('LakeClean');
    expect(form.get('message')).toContain(invoice.number);

    // Trying the connection sends a test text to the number given.
    const tried = await s.owner.post('/api/v1/integrations/sms/test', { to: '0711111111' });
    expect(tried.status, JSON.stringify(tried.body)).toBe(200);
    expect(tried.body.data.ok).toBe(true);
    expect(new URLSearchParams(calls.at(-1)!.body).get('to')).toBe('94711111111');
    expect((await s.owner.post('/api/v1/integrations/sms/test', {})).status).toBe(400);
    expect((await s.staff.post('/api/v1/integrations/sms/test', { to: '0711111111' })).status).toBe(
      403,
    );

    // WhatsApp: a template message with the text as its one variable.
    await connect(s, 'whatsapp', {
      phoneNumberId: '10987654321',
      templateName: 'workproof_update',
      templateLanguage: 'en',
      accessToken: 'EAAG-secret',
    });
    await s.owner.patch(`/api/v1/customers/${s.customerId}`, { preferredChannel: 'WHATSAPP' });
    const quote = (await s.owner.post('/api/v1/quotes', { customerId: s.customerId, lines: LINES }))
      .body.data;
    expect((await s.owner.post(`/api/v1/quotes/${quote.id}/send`)).status).toBe(200);
    const wa = calls.filter((c) => c.url.host === 'graph.facebook.com');
    expect(wa).toHaveLength(1);
    expect(wa[0]!.url.pathname).toBe('/v21.0/10987654321/messages');
    expect(wa[0]!.headers.authorization).toBe('Bearer EAAG-secret');
    const msg = JSON.parse(wa[0]!.body);
    expect(msg).toMatchObject({
      to: '94771234567',
      type: 'template',
      template: { name: 'workproof_update', language: { code: 'en' } },
    });
    expect(msg.template.components[0].parameters[0].text).toContain(quote.number);

    // The provider refuses: the invoice is still issued, the connection shows the
    // problem and the admins are told.
    fakeProviders({
      'graph.facebook.com': () =>
        new Response(JSON.stringify({ error: { message: 'Invalid OAuth access token' } }), {
          status: 401,
        }),
    });
    const again = await issuedInvoice(s);
    expect(again.id).toBeTruthy();
    const list = (await s.owner.get('/api/v1/integrations')).body.data;
    const whatsapp = list.find((i: { provider: string }) => i.provider === 'whatsapp');
    expect(whatsapp).toMatchObject({ status: 'ERROR' });
    expect(whatsapp.lastError).toContain('Invalid OAuth access token');
    const inbox = (await s.owner.get('/api/v1/notifications')).body.data;
    expect(inbox.some((n: { eventType: string }) => n.eventType === 'integration.failed')).toBe(
      true,
    );
  });

  it('takes card payments through Stripe: signed events only, recorded once', async () => {
    const s = await jobSetup();
    const calls = fakeProviders();
    const tenantId = await tenantOf(s);
    await s.owner.patch(`/api/v1/customers/${s.customerId}`, { email: 'accounts@lakeside.lk' });
    await connect(s, 'stripe', {
      secretKey: 'sk_test_secret',
      webhookSecret: 'whsec_stripe_secret',
    });
    expect((await s.owner.post('/api/v1/integrations/stripe/test', {})).body.data.ok).toBe(true);

    const before = sentEmails.length;
    const invoice = await issuedInvoice(s);
    const mail = sentEmails.slice(before).find((m) => m.to === 'accounts@lakeside.lk');
    expect(mail?.text).toContain('Pay online:');
    const token = tokenFrom(mail!.text)!;
    expect(token).toBeTruthy();
    // The company sees the same link on the invoice, to send another way.
    const detail = (await s.owner.get(`/api/v1/invoices/${invoice.id}`)).body.data;
    expect(detail.payUrl).toBe(`http://localhost:3000/pay/${token}`);

    const pub = request(app);
    const view = await pub.get(`/api/v1/pay/${token}`);
    expect(view.status).toBe(200);
    expect(view.body.data).toMatchObject({
      number: invoice.number,
      balanceDue: invoice.total,
      canPay: true,
      provider: 'stripe',
    });
    // A changed token is refused.
    const forged = `${token.slice(0, 95)}${token.endsWith('A') ? 'B' : 'A'}`;
    expect((await pub.get(`/api/v1/pay/${forged}`)).status).toBe(404);

    const start = await pub.post(`/api/v1/pay/${token}/checkout`).set('Origin', ORIGIN);
    expect(start.status, JSON.stringify(start.body)).toBe(200);
    expect(start.body.data).toEqual({
      kind: 'redirect',
      url: 'https://checkout.stripe.com/c/pay/cs_test_1',
    });
    const created = calls.find((c) => c.url.pathname === '/v1/checkout/sessions')!;
    const form = new URLSearchParams(created.body);
    expect(created.headers.authorization).toBe('Bearer sk_test_secret');
    expect(form.get('line_items[0][price_data][currency]')).toBe('lkr');
    expect(form.get('line_items[0][price_data][unit_amount]')).toBe(
      String(Math.round(Number(invoice.total) * 100)),
    );
    expect(form.get('customer_email')).toBe('accounts@lakeside.lk');
    const checkoutId = form.get('metadata[checkoutId]')!;

    const event = JSON.stringify({
      id: 'evt_paid_1',
      type: 'checkout.session.completed',
      created: Math.floor(Date.now() / 1000),
      data: {
        object: {
          id: 'cs_test_1',
          amount_total: Math.round(Number(invoice.total) * 100),
          currency: 'lkr',
          payment_status: 'paid',
          metadata: { checkoutId, tenantId, invoiceId: invoice.id },
        },
      },
    });
    const hook = (body: string, signature: string) =>
      pub
        .post(`/api/v1/integrations/webhooks/stripe/${tenantId}`)
        .set('Content-Type', 'application/json')
        .set('Stripe-Signature', signature)
        .send(body);
    expect((await hook(event, signStripe(event, 'whsec_wrong'))).status).toBe(403);
    const old = Math.floor(Date.now() / 1000) - 3600;
    expect((await hook(event, signStripe(event, 'whsec_stripe_secret', old))).status).toBe(403);
    const paid = await hook(event, signStripe(event, 'whsec_stripe_secret'));
    expect(paid.status, JSON.stringify(paid.body)).toBe(200);
    expect(paid.body.data).toMatchObject({ duplicate: false });
    // Stripe retries: acknowledged, nothing more recorded.
    expect((await hook(event, signStripe(event, 'whsec_stripe_secret'))).body.data).toMatchObject({
      duplicate: true,
    });

    const after = (await s.owner.get(`/api/v1/invoices/${invoice.id}`)).body.data;
    expect(after.status).toBe('PAID');
    expect(after.payments).toHaveLength(1);
    expect(after.payments[0]).toMatchObject({ method: 'ONLINE' });
    const done = await pub.get(`/api/v1/pay/${token}`);
    expect(done.body.data).toMatchObject({ status: 'PAID', canPay: false });
    expect((await pub.post(`/api/v1/pay/${token}/checkout`).set('Origin', ORIGIN)).status).toBe(
      409,
    );
  });

  it('takes payments through PayHere: a signed form, and a notice that cannot be replayed', async () => {
    const s = await jobSetup();
    fakeProviders();
    const tenantId = await tenantOf(s);
    await connect(s, 'payhere', {
      merchantId: '1211149',
      mode: 'sandbox',
      merchantSecret: 'payhere-merchant-secret',
    });
    const invoice = await issuedInvoice(s);

    const detail = (await s.owner.get(`/api/v1/invoices/${invoice.id}`)).body.data;
    const token = tokenFrom(detail.payUrl)!;
    expect(token).toBeTruthy();

    const pub = request(app);
    const start = await pub.post(`/api/v1/pay/${token}/checkout`).set('Origin', ORIGIN);
    expect(start.status, JSON.stringify(start.body)).toBe(200);
    const { kind, action, fields } = start.body.data;
    expect(kind).toBe('form');
    expect(action).toBe('https://sandbox.payhere.lk/pay/checkout');
    expect(fields).toMatchObject({
      merchant_id: '1211149',
      currency: 'LKR',
      amount: Number(invoice.total).toFixed(2),
      notify_url: `http://localhost:3000/api/v1/integrations/webhooks/payhere/${tenantId}`,
    });
    expect(fields.hash).toMatch(/^[0-9A-F]{32}$/);

    const notice = {
      merchant_id: '1211149',
      order_id: fields.order_id,
      payment_id: '320025071278',
      payhere_amount: fields.amount,
      payhere_currency: 'LKR',
      status_code: '2',
    };
    const notify = (n: Record<string, string>) =>
      pub
        .post(`/api/v1/integrations/webhooks/payhere/${tenantId}`)
        .type('form')
        .send(new URLSearchParams(n).toString());
    expect((await notify({ ...notice, md5sig: signNotice(notice, 'wrong-secret') })).status).toBe(
      403,
    );
    const ok = await notify({ ...notice, md5sig: signNotice(notice, 'payhere-merchant-secret') });
    expect(ok.status, JSON.stringify(ok.body)).toBe(200);
    // Replayed with another payment id (not covered by the signature): ignored.
    const replay = { ...notice, payment_id: '999' };
    expect(
      (await notify({ ...replay, md5sig: signNotice(replay, 'payhere-merchant-secret') })).body
        .data,
    ).toMatchObject({ duplicate: true });

    const after = (await s.owner.get(`/api/v1/invoices/${invoice.id}`)).body.data;
    expect(after.status).toBe('PAID');
    expect(after.payments).toHaveLength(1);
    await withTenant(tenantId, async (tx) => {
      const c = await tx.paymentCheckout.findUniqueOrThrow({ where: { id: fields.order_id } });
      expect(c).toMatchObject({ status: 'PAID', providerRef: '320025071278', provider: 'payhere' });
    });
  });

  it('puts new sites on the map when Maps is connected', async () => {
    const s = await jobSetup();
    const calls = fakeProviders();
    await connect(s, 'maps', { apiKey: 'AIza-test-key' });
    const site = await s.owner.post(`/api/v1/customers/${s.customerId}/sites`, {
      label: 'Warehouse',
      address: '45 Peradeniya Road, Kandy',
    });
    expect(site.status).toBe(201);
    expect(site.body.data).toMatchObject({ latitude: '7.290572', longitude: '80.633726' });
    const lookup = calls.find((c) => c.url.host === 'maps.googleapis.com')!;
    expect(lookup.url.searchParams.get('address')).toBe('45 Peradeniya Road, Kandy');
    expect(lookup.url.searchParams.get('region')).toBe('lk');

    // Points given by hand are kept as they are.
    const manual = await s.owner.post(`/api/v1/customers/${s.customerId}/sites`, {
      label: 'Gate',
      address: 'Somewhere',
      latitude: 6.9,
      longitude: 79.8,
    });
    expect(manual.body.data).toMatchObject({ latitude: '6.9', longitude: '79.8' });
    expect(calls.filter((c) => c.url.host === 'maps.googleapis.com')).toHaveLength(1);
  });

  it('gives each person a private calendar feed of their jobs, which they can replace or stop', async () => {
    const s = await jobSetup();
    expect((await s.staff.get('/api/v1/calendar-feeds/me')).body.data).toMatchObject({
      available: false,
      active: false,
    });
    expect((await s.staff.post('/api/v1/calendar-feeds/me')).status).toBe(409);
    await connect(s, 'calendar', {});
    // Two or more days ahead, on a weekday: staff do not work at weekends, so a
    // weekend job would be refused as outside working hours.
    const soon = new Date(Date.now() + 2 * 86_400_000);
    while (soon.getUTCDay() === 0 || soon.getUTCDay() === 6) soon.setUTCDate(soon.getUTCDate() + 1);
    soon.setUTCHours(4, 0, 0, 0);
    await newJob(s, {
      title: 'Boiler check, floor 2',
      assigneeIds: [s.staff.userId],
      scheduledStart: soon.toISOString(),
      scheduledEnd: new Date(soon.getTime() + 2 * 3_600_000).toISOString(),
    });
    await newJob(s, {
      title: 'Not mine',
      scheduledStart: soon.toISOString(),
      scheduledEnd: new Date(soon.getTime() + 3_600_000).toISOString(),
    });

    const made = await s.staff.post('/api/v1/calendar-feeds/me');
    expect(made.status, JSON.stringify(made.body)).toBe(200);
    const url = new URL(made.body.data.url);
    expect(url.pathname).toMatch(/^\/api\/v1\/calendar-feeds\/[A-Za-z0-9_-]+\.ics$/);
    const pub = request(app);
    const ics = await pub.get(url.pathname);
    expect(ics.status).toBe(200);
    expect(ics.headers['content-type']).toContain('text/calendar');
    expect(ics.text).toContain('BEGIN:VCALENDAR');
    expect(ics.text).toContain('Boiler check\\, floor 2');
    expect(ics.text).toContain('LOCATION:Main building\\, 12 Lake Road\\, Kandy');
    expect(ics.text).not.toContain('Not mine');
    expect(ics.text).not.toContain('Gate code');
    expect(ics.text.split('\r\n').every((l) => Buffer.byteLength(l) <= 75)).toBe(true);
    expect((await s.staff.get('/api/v1/calendar-feeds/me')).body.data.active).toBe(true);

    // A new address replaces the old one.
    const again = await s.staff.post('/api/v1/calendar-feeds/me');
    expect((await pub.get(url.pathname)).status).toBe(404);
    const second = new URL(again.body.data.url).pathname;
    expect((await pub.get(second)).status).toBe(200);
    // The company switching calendars off stops every feed.
    await s.owner.post('/api/v1/integrations/calendar/disconnect');
    expect((await pub.get(second)).status).toBe(404);
    await connect(s, 'calendar', {});
    // Stopping it.
    const del = await s.staff.agent.delete('/api/v1/calendar-feeds/me').set('Origin', ORIGIN);
    expect(del.status).toBe(200);
    expect((await pub.get(second)).status).toBe(404);
  });

  it('exports issued invoices for Xero or QuickBooks once accounting is switched on', async () => {
    const s = await jobSetup();
    const invoice = await issuedInvoice(s);
    // A day either side: the company's own date can differ from the UTC date.
    const day = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
    const today = day(-1);
    const q = `from=${day(-1)}&to=${day(1)}`;
    expect((await s.owner.get(`/api/v1/invoices/accounting-export?${q}`)).status).toBe(409);
    await connect(s, 'accounting', { format: 'xero', salesAccount: '4000' });

    const xero = await s.owner.get(`/api/v1/invoices/accounting-export?${q}`);
    expect(xero.status).toBe(200);
    expect(xero.headers['content-type']).toContain('text/csv');
    expect(xero.headers['content-disposition']).toContain(`invoices-xero-${today}`);
    const rows = xero.text.trim().split('\r\n');
    expect(rows[0]).toContain('"*ContactName"');
    expect(rows[1]).toContain('"Lakeside Hotel"');
    expect(rows[1]).toContain(`"${invoice.number}"`);
    expect(rows[1]).toContain('"4000"');
    expect(rows[1]).toContain('"Tax on Sales"');

    const qb = await s.owner.get(`/api/v1/invoices/accounting-export?${q}&format=quickbooks`);
    expect(qb.text.split('\r\n')[0]).toContain('"InvoiceNo"');
    expect(qb.text).toContain('"3000.00"');
    expect((await s.staff.get(`/api/v1/invoices/accounting-export?${q}`)).status).toBe(403);
  });
});
