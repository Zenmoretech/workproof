import { Router, type Request, type Response } from 'express';
import { evidenceLibraryQuery, type EvidenceLibraryQuery } from '@workproof/shared';
import { paginated } from '../../common/http/pagination';
import { authenticate } from '../../common/middleware/authenticate';
import { requireModule } from '../../common/middleware/require-module';
import { requirePermission } from '../../common/middleware/require-permission';
import { tenantContext } from '../../common/middleware/tenant-context';
import { validate } from '../../common/middleware/validate';
import * as service from './evidence.service';

/**
 * /api/v1/evidence — the evidence library (spec §5 /app/evidence): evidence from
 * every job the caller may see, filterable by job, customer, type, visibility and
 * date. Upload and changes stay on each job (/jobs/:id/evidence).
 */
export const evidenceLibraryRouter = Router();

evidenceLibraryRouter.use(authenticate(), tenantContext, requireModule('evidence'));

evidenceLibraryRouter.get(
  '/',
  requirePermission('evidence.read'),
  validate({ query: evidenceLibraryQuery }),
  async (req: Request, res: Response) =>
    paginated(req, res, await service.library(req.auth!, req.valid!.query as EvidenceLibraryQuery)),
);
