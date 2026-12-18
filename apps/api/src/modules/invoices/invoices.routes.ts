import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import {
  accountingExportQuery,
  createInvoiceSchema,
  financeListQuery,
  issueInvoiceSchema,
  recordPaymentSchema,
  reversePaymentSchema,
  taxRateSchema,
  updateInvoiceSchema,
  voidInvoiceSchema,
  type AccountingExportQuery,
  type CreateInvoiceInput,
  type FinanceListQuery,
  type RecordPaymentInput,
  type TaxRateInput,
  type UpdateInvoiceInput,
} from '@workproof/shared';
import { paginated } from '../../common/http/pagination';
import { created, ok } from '../../common/http/response';
import { idempotency } from '../../common/idempotency/idempotency';
import { PrismaIdempotencyStore } from '../../common/idempotency/store';
import { authenticate } from '../../common/middleware/authenticate';
import { requireModule } from '../../common/middleware/require-module';
import { requirePermission } from '../../common/middleware/require-permission';
import { tenantContext } from '../../common/middleware/tenant-context';
import { validate } from '../../common/middleware/validate';
import { accountingExport } from './accounting-export';
import { langOf, pdfQuery, sendPdf } from '../../common/pdf/send';
import * as service from './invoices.service';

/** /api/v1/invoices (spec F12). Issuing and payments need their own permissions (AC-10). */
export const invoicesRouter = Router();

const id = z.object({ id: z.string().uuid() });
const paymentParams = id.extend({ paymentId: z.string().uuid() });
const ctx = (req: Request) => ({ auth: req.auth!, requestId: String(req.id) });
const idOf = (req: Request) => (req.valid!.params as { id: string }).id;
const read = requirePermission('invoice.read', 'invoice.issue', 'payment.record');
const issue = requirePermission('invoice.issue');
/** A payment sent twice (double click, retry) is recorded once (spec §13 idempotency). */
const onceOnly = idempotency({ store: new PrismaIdempotencyStore(), required: false });

invoicesRouter.use(authenticate(), tenantContext, requireModule('finance'));

invoicesRouter.get(
  '/',
  read,
  validate({ query: financeListQuery }),
  async (req: Request, res: Response) =>
    paginated(req, res, await service.list(req.auth!, req.valid!.query as FinanceListQuery)),
);
invoicesRouter.post(
  '/',
  issue,
  validate({ body: createInvoiceSchema }),
  async (req: Request, res: Response) =>
    created(req, res, await service.create(ctx(req), req.valid!.body as CreateInvoiceInput)),
);
/** Invoices for Xero or QuickBooks (spec F14 "Accounting"), as a CSV download. */
invoicesRouter.get(
  '/accounting-export',
  requirePermission('invoice.read'),
  validate({ query: accountingExportQuery }),
  async (req: Request, res: Response) => {
    const out = await accountingExport(ctx(req), req.valid!.query as AccountingExportQuery);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${out.filename}"`);
    return res.send(out.csv);
  },
);
invoicesRouter.get('/:id', read, validate({ params: id }), async (req: Request, res: Response) =>
  ok(req, res, await service.get(req.auth!, idOf(req))),
);
invoicesRouter.get(
  '/:id/pdf',
  read,
  validate({ params: id, query: pdfQuery }),
  async (req: Request, res: Response) =>
    sendPdf(res, await service.pdf({ auth: req.auth! }, idOf(req), langOf(req))),
);
invoicesRouter.patch(
  '/:id',
  issue,
  validate({ params: id, body: updateInvoiceSchema }),
  async (req: Request, res: Response) =>
    ok(req, res, await service.update(ctx(req), idOf(req), req.valid!.body as UpdateInvoiceInput)),
);
invoicesRouter.post(
  '/:id/issue',
  issue,
  validate({ params: id, body: issueInvoiceSchema }),
  async (req: Request, res: Response) =>
    ok(
      req,
      res,
      await service.issue(
        ctx(req),
        idOf(req),
        (req.valid!.body as { dueAt?: string | null }).dueAt,
      ),
    ),
);
invoicesRouter.post(
  '/:id/void',
  issue,
  validate({ params: id, body: voidInvoiceSchema }),
  async (req: Request, res: Response) =>
    ok(
      req,
      res,
      await service.voidInvoice(
        ctx(req),
        idOf(req),
        (req.valid!.body as { reason: string }).reason,
      ),
    ),
);
invoicesRouter.post(
  '/:id/payments',
  requirePermission('payment.record'),
  validate({ params: id, body: recordPaymentSchema }),
  onceOnly,
  async (req: Request, res: Response) =>
    created(
      req,
      res,
      await service.recordPayment(ctx(req), idOf(req), req.valid!.body as RecordPaymentInput),
    ),
);
invoicesRouter.post(
  '/:id/payments/:paymentId/reverse',
  requirePermission('payment.record'),
  validate({ params: paymentParams, body: reversePaymentSchema }),
  async (req: Request, res: Response) => {
    const p = req.valid!.params as { id: string; paymentId: string };
    return ok(
      req,
      res,
      await service.reversePayment(
        ctx(req),
        p.id,
        p.paymentId,
        (req.valid!.body as { reason: string }).reason,
      ),
    );
  },
);

/** /api/v1/tax-rates: country-specific, versioned by dates (spec §6.9). */
export const taxRatesRouter = Router();
taxRatesRouter.use(authenticate(), tenantContext, requireModule('finance'));
taxRatesRouter.get(
  '/',
  requirePermission('invoice.read', 'invoice.issue', 'quote.create', 'quote.read'),
  async (req: Request, res: Response) => ok(req, res, await service.listTaxRates(req.auth!)),
);
taxRatesRouter.post(
  '/',
  issue,
  validate({ body: taxRateSchema }),
  async (req: Request, res: Response) =>
    created(req, res, await service.addTaxRate(ctx(req), req.valid!.body as TaxRateInput)),
);
