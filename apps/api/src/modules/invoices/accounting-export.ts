import { prisma, withTenant } from '@workproof/db';
import { formatJobNumber, type AccountingExportQuery } from '@workproof/shared';
import { dayStart, dayIn, nextDay } from '../../common/dates';
import { AppError } from '../../common/errors/app-error';
import { recordActivity } from '../../common/events/activity';
import type { AuthContext } from '../../types/express';
import { csvCell } from '../customers/customers.policy';
import { secretsFor } from '../integrations/integrations.service';
import { money } from './documents';
import { formatInvoiceNumber, invoiceScope } from './invoices.service';

/**
 * Accounting export (spec F14 "Accounting"): issued invoices, one row per line,
 * in the import layout of Xero ("Sales invoices" CSV) or QuickBooks Online
 * ("Import invoices" CSV). Dates are day/month/year, as both accept for
 * Sri Lankan, UK and Australian company files. Void invoices are left out.
 */

type Ctx = { auth: AuthContext; requestId: string };

const XERO = [
  '*ContactName',
  'EmailAddress',
  '*InvoiceNumber',
  'Reference',
  '*InvoiceDate',
  '*DueDate',
  '*Description',
  '*Quantity',
  '*UnitAmount',
  'Discount',
  '*AccountCode',
  '*TaxType',
  'TaxAmount',
  'Currency',
];
const QUICKBOOKS = [
  'InvoiceNo',
  'Customer',
  'InvoiceDate',
  'DueDate',
  'Memo',
  'Item(Product/Service)',
  'ItemDescription',
  'ItemQuantity',
  'ItemRate',
  'ItemAmount',
  'ItemTaxCode',
  'ItemTaxAmount',
  'Currency',
];

const dmy = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}`;

export async function accountingExport(ctx: Ctx, q: AccountingExportQuery) {
  const { auth } = ctx;
  const conn = await secretsFor(auth.tenantId, 'accounting');
  if (!conn) {
    throw new AppError(
      'CONFLICT',
      'Accounting export is not switched on. Turn it on in Settings > Integrations.',
    );
  }
  const format = q.format ?? (conn.settings.format === 'quickbooks' ? 'quickbooks' : 'xero');
  const account = conn.settings.salesAccount || (format === 'xero' ? '200' : 'Sales');
  const { timezone } = await prisma.tenant.findUniqueOrThrow({
    where: { id: auth.tenantId },
    select: { timezone: true },
  });
  const rows = await withTenant(auth.tenantId, async (tx) => {
    const invoices = await tx.invoice.findMany({
      where: {
        AND: [
          invoiceScope(auth),
          { status: { notIn: ['DRAFT', 'VOID'] } },
          {
            issuedAt: {
              gte: dayStart(q.from, timezone),
              lt: dayStart(nextDay(q.to), timezone),
            },
          },
        ],
      },
      include: {
        customer: { select: { name: true, email: true } },
        job: { select: { jobNumber: true } },
        lines: { orderBy: { sortOrder: 'asc' } },
      },
      orderBy: { invoiceNumber: 'asc' },
      take: 5000,
    });
    await recordActivity(tx, {
      tenantId: auth.tenantId,
      actorId: auth.userId,
      entityType: 'tenant',
      entityId: auth.tenantId,
      action: 'invoice.accounting_exported',
      metadata: { format, from: q.from, to: q.to, invoices: invoices.length },
      requestId: ctx.requestId,
    });
    return invoices;
  });

  const out: string[][] = [format === 'xero' ? XERO : QUICKBOOKS];
  for (const i of rows) {
    const number = formatInvoiceNumber(i.invoiceNumber) ?? '';
    const issued = dmy(dayIn(i.issuedAt!, timezone));
    const due = i.dueAt ? dmy(i.dueAt.toISOString().slice(0, 10)) : issued;
    const reference = i.job ? formatJobNumber(i.job.jobNumber) : '';
    for (const l of i.lines) {
      const taxType =
        conn.settings.taxType || (Number(l.taxRate) > 0 ? 'Tax on Sales' : 'Tax Exempt');
      if (format === 'xero') {
        out.push([
          i.customer.name,
          i.customer.email ?? '',
          number,
          reference,
          issued,
          due,
          l.description,
          String(l.quantity),
          money(l.unitPrice, i.currency),
          Number(l.discountPercent) > 0 ? String(l.discountPercent) : '',
          account,
          taxType,
          money(l.lineTax, i.currency),
          i.currency,
        ]);
      } else {
        out.push([
          number,
          i.customer.name,
          issued,
          due,
          reference,
          account,
          l.description,
          String(l.quantity),
          money(l.unitPrice, i.currency),
          money(Number(l.lineSubtotal) - Number(l.lineDiscount), i.currency),
          conn.settings.taxType || (Number(l.taxRate) > 0 ? 'TAX' : 'NON'),
          money(l.lineTax, i.currency),
          i.currency,
        ]);
      }
    }
  }
  return {
    format,
    filename: `invoices-${format}-${q.from}-to-${q.to}.csv`,
    csv: `${out.map((r) => r.map(csvCell).join(',')).join('\r\n')}\r\n`,
  };
}
