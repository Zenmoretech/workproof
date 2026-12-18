import { Router, type Request, type Response } from 'express';
import { reportQuery, type ReportQuery } from '@workproof/shared';
import { AppError } from '../../common/errors/app-error';
import { recordActivity } from '../../common/events/activity';
import { ok } from '../../common/http/response';
import { authenticate } from '../../common/middleware/authenticate';
import { requirePermission } from '../../common/middleware/require-permission';
import { tenantContext } from '../../common/middleware/tenant-context';
import { validate } from '../../common/middleware/validate';
import { prisma, withTenant } from '@workproof/db';
import { sendPdf } from '../../common/pdf/send';
import { reportPdf } from './report-pdf';
import * as service from './reports.service';

/**
 * /api/v1/reports (spec F13). JSON for screens (report.read); CSV and PDF downloads
 * need report.export (spec §6.10) and are recorded in the activity log.
 */
export const reportsRouter = Router();

reportsRouter.use(authenticate(), tenantContext);

reportsRouter.get('/overview', async (req: Request, res: Response) =>
  ok(req, res, await service.overview(req.auth!)),
);

const REPORTS = {
  operations: service.operations,
  quality: service.quality,
  financial: service.financial,
  receivables: service.receivables,
} as const;

for (const [name, run] of Object.entries(REPORTS)) {
  reportsRouter.get(
    `/${name}`,
    requirePermission('report.read'),
    validate({ query: reportQuery }),
    async (req: Request, res: Response) => {
      const q = req.valid!.query as ReportQuery;
      const auth = req.auth!;
      // Money reports also need a finance permission.
      if (
        (name === 'financial' || name === 'receivables') &&
        !['invoice.read', 'invoice.issue', 'payment.record'].some((p) =>
          auth.permissions.has(p as never),
        )
      ) {
        throw AppError.forbidden();
      }
      const result = await run(auth, q);
      if (q.format === 'json') return ok(req, res, result);
      if (!auth.permissions.has('report.export')) throw AppError.forbidden();
      await withTenant(auth.tenantId, (tx) =>
        recordActivity(tx, {
          tenantId: auth.tenantId,
          actorId: auth.userId,
          entityType: 'tenant',
          entityId: auth.tenantId,
          action: 'report.exported',
          metadata: { report: name, from: q.from, to: q.to, format: q.format },
          requestId: String(req.id),
        }),
      );
      const tables = service.tablesFor(name, result as unknown as Record<string, unknown>);
      if (q.format === 'pdf') {
        const { name: company } = await prisma.tenant.findUniqueOrThrow({
          where: { id: auth.tenantId },
          select: { name: true },
        });
        return sendPdf(res, await reportPdf(name, company, result.meta, tables));
      }
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="${name}-${q.from}-to-${q.to}.csv"`,
      );
      return res.send(service.toCsv(name, result.meta, tables));
    },
  );
}
