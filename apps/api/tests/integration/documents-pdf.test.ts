import { prisma } from '@workproof/db';
import request from 'supertest';
import { afterAll, describe, expect, it } from 'vitest';
import { sentEmails } from '../../src/adapters/email/provider';
import { payToken } from '../../src/modules/online-payments/online-payments.service';
import { addMember, app, client, GOOD_PASSWORD, uniqueEmail } from '../helpers';
import { jobSetup, newJob, type Setup } from '../jobs-fixture';

/**
 * Downloadable PDF documents (spec §5 invoice detail "downloadable document",
 * §6.10 "Export CSV/PDF only for users with report.export permission") over
 * HTTP against Postgres (DB_TESTS=1).
 */

type Res = { status: number; headers: Record<string, string>; body: Buffer };
const binary = (res: NodeJS.ReadableStream, done: (err: Error | null, body: Buffer) => void) => {
  const chunks: Buffer[] = [];
  res.on('data', (c: Buffer) => chunks.push(c));
  res.on('end', () => done(null, Buffer.concat(chunks)));
};
async function download(
  agent: ReturnType<typeof request.agent> | ReturnType<typeof request>,
  url: string,
) {
  return (await agent
    .get(url)
    .buffer(true)
    .parse(binary as never)) as unknown as Res;
}

function expectPdf(res: Res, filename: RegExp) {
  expect(res.status).toBe(200);
  expect(res.headers['content-type']).toBe('application/pdf');
  expect(res.headers['content-disposition']).toMatch(filename);
  expect(res.headers['cache-control']).toBe('private, no-store');
  expect(res.body.subarray(0, 5).toString()).toBe('%PDF-');
  expect(res.body.subarray(-6).toString()).toContain('%%EOF');
}

async function draftInvoice(s: Setup, customerId = s.customerId) {
  const inv = await s.owner.post('/api/v1/invoices', {
    customerId,
    currency: 'LKR',
    lines: [
      {
        description: 'குளிரூட்டி சேவை (AC service)',
        quantity: '2',
        unitPrice: '4500',
        taxRate: '18',
      },
      { description: 'Callout fee', quantity: '1', unitPrice: '1500' },
    ],
    notes: 'Thank you.\nநன்றி.',
  });
  expect(inv.status, JSON.stringify(inv.body)).toBe(201);
  return inv.body.data as { id: string };
}

async function issuedInvoice(s: Setup, customerId = s.customerId) {
  const { id } = await draftInvoice(s, customerId);
  const issued = await s.owner.post(`/api/v1/invoices/${id}/issue`, { dueAt: '2030-02-01' });
  expect(issued.status).toBe(200);
  return issued.body.data as { id: string; number: string };
}

async function portalClient(s: Setup) {
  const email = uniqueEmail('customer');
  const inv = await s.owner.post(`/api/v1/customers/${s.customerId}/portal-accounts`, {
    email,
    name: 'Nimali Perera',
  });
  expect(inv.status).toBe(201);
  const mail = [...sentEmails].reverse().find((m) => m.to === email);
  const token = mail?.text.match(/\/portal-invite\/([A-Za-z0-9_-]+)/)?.[1];
  const c = client();
  const acc = await c.post('/api/v1/portal-invitations/accept', {
    token,
    name: 'Nimali Perera',
    password: GOOD_PASSWORD,
    acceptTerms: true,
  });
  expect(acc.status, JSON.stringify(acc.body)).toBe(200);
  return c;
}

describe.skipIf(process.env.DB_TESTS !== '1')('PDF documents', () => {
  afterAll(() => prisma.$disconnect());

  it('staff download an issued invoice in English or Tamil; drafts and other companies are refused', async () => {
    const s = await jobSetup();
    const invoice = await issuedInvoice(s);

    const en = await download(s.owner.agent, `/api/v1/invoices/${invoice.id}/pdf`);
    expectPdf(en, new RegExp(`attachment; filename="invoice-${invoice.number}\\.pdf"`));
    // The document title (not compressed) names the invoice.
    expect(en.body.toString('latin1')).toContain(`(Invoice ${invoice.number})`);

    const ta = await download(s.owner.agent, `/api/v1/invoices/${invoice.id}/pdf?lang=ta`);
    expectPdf(ta, /invoice-/);
    expect((await s.owner.get(`/api/v1/invoices/${invoice.id}/pdf?lang=fr`)).status).toBe(400);

    // A draft has no document yet.
    const draft = await draftInvoice(s);
    const d = await s.owner.get(`/api/v1/invoices/${draft.id}/pdf`);
    expect(d.status).toBe(409);
    expect(d.body.error.code).toBe('CONFLICT');

    // Field staff cannot read invoices; another company cannot see this one.
    expect((await s.staff.get(`/api/v1/invoices/${invoice.id}/pdf`)).status).toBe(403);
    const other = await jobSetup();
    expect((await other.owner.get(`/api/v1/invoices/${invoice.id}/pdf`)).status).toBe(404);
  });

  it('a portal customer downloads only their own issued invoices', async () => {
    const s = await jobSetup();
    const mine = await issuedInvoice(s);
    const myDraft = await draftInvoice(s);
    const otherCustomer = await s.owner.post('/api/v1/customers', {
      customerType: 'BUSINESS',
      name: 'Hill Top Cafe',
    });
    const theirs = await issuedInvoice(s, otherCustomer.body.data.id);

    const c = await portalClient(s);
    expectPdf(await download(c.agent, `/api/v1/portal/invoices/${mine.id}/pdf`), /invoice-/);
    expect((await c.get(`/api/v1/portal/invoices/${theirs.id}/pdf`)).status).toBe(404);
    expect((await c.get(`/api/v1/portal/invoices/${myDraft.id}/pdf`)).status).toBe(404);
    // Staff sessions are not portal sessions.
    expect((await s.owner.get(`/api/v1/portal/invoices/${mine.id}/pdf`)).status).toBe(403);
  });

  it('a pay link also gives the invoice document; a forged link does not', async () => {
    const s = await jobSetup();
    const invoice = await issuedInvoice(s);
    const tenantId = (await s.owner.get('/api/v1/auth/me')).body.data.activeTenant.id as string;
    const token = payToken(tenantId, invoice.id);
    expectPdf(await download(request(app), `/api/v1/pay/${token}/pdf`), /invoice-/);
    const forged = `${token.slice(0, -4)}AAAA`;
    expect((await request(app).get(`/api/v1/pay/${forged}/pdf`)).status).toBe(404);
  });

  it('reports export as PDF only with report.export, and the export is logged', async () => {
    const s = await jobSetup();
    await newJob(s, { title: 'Lobby deep clean' });
    const range = 'from=2030-01-01&to=2030-01-31';

    const pdf = await download(s.owner.agent, `/api/v1/reports/operations?${range}&format=pdf`);
    expectPdf(pdf, /attachment; filename="operations-2030-01-01-to-2030-01-31\.pdf"/);
    expect(pdf.body.toString('latin1')).toContain('(Operations report 2030-01-01 to 2030-01-31)');
    for (const name of ['quality', 'financial', 'receivables'])
      expectPdf(
        await download(s.owner.agent, `/api/v1/reports/${name}?${range}&format=pdf`),
        /\.pdf"/,
      );

    const manager = await addMember(s.owner, 'operations_manager');
    expect((await manager.get(`/api/v1/reports/operations?${range}&format=pdf`)).status).toBe(403);

    const log = (await s.owner.get('/api/v1/activity?action=report.exported')).body.data;
    expect(log.map((e: { metadata: { format: string } }) => e.metadata.format)).toContain('pdf');
  });
});
