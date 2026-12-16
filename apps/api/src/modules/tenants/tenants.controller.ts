import type { Request, Response } from 'express';
import type { CloseCompanyInput, UpdateCompanyInput } from '@workproof/shared';
import { ok } from '../../common/http/response';
import * as closure from './closure';
import { exportCompany as exportCompany_ } from './export';
import * as service from './tenants.service';

export async function getCompany(req: Request, res: Response) {
  return ok(req, res, await service.getCompany(req.auth!));
}

export async function updateCompany(req: Request, res: Response) {
  const input = req.valid!.body as UpdateCompanyInput;
  return ok(req, res, await service.updateCompany(req.auth!, input, String(req.id)));
}

export async function getOnboarding(req: Request, res: Response) {
  return ok(req, res, await service.getOnboarding(req.auth!));
}

export async function getClosure(req: Request, res: Response) {
  return ok(req, res, await closure.closureStatus(req.auth!.tenantId));
}

export async function requestClosure(req: Request, res: Response) {
  const input = req.valid!.body as CloseCompanyInput;
  return ok(req, res, await closure.requestClosure(req.auth!, input, String(req.id)));
}

export async function cancelClosure(req: Request, res: Response) {
  return ok(req, res, await closure.cancelClosure(req.auth!, String(req.id)));
}

/** The whole company as one JSON file download (owners only). */
export async function exportCompany(req: Request, res: Response) {
  const body = await exportCompany_(req.auth!, String(req.id));
  const day = new Date().toISOString().slice(0, 10);
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="workproof-export-${day}.json"`);
  res.setHeader('Cache-Control', 'no-store');
  res.send(body);
}
