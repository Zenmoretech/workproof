import { Router } from 'express';
import { ok } from '../../common/http/response';
import { history } from './customers.history';
import { z } from 'zod';
import {
  createContactSchema,
  createCustomerSchema,
  createNoteSchema,
  createSiteSchema,
  customerListQuery,
  updateContactSchema,
  updateCustomerSchema,
  timelineQuery,
  updateSiteSchema,
} from '@workproof/shared';
import { authenticate, requireVerifiedEmail } from '../../common/middleware/authenticate';
import { requirePermission } from '../../common/middleware/require-permission';
import { tenantContext } from '../../common/middleware/tenant-context';
import { validate } from '../../common/middleware/validate';
import * as c from './customers.controller';

/** /api/v1/customers (spec F3). */
export const customersRouter = Router();

const id = z.object({ id: z.string().uuid() });
const siteParams = id.extend({ siteId: z.string().uuid() });
const contactParams = id.extend({ contactId: z.string().uuid() });

const read = requirePermission('customer.read');
const write = requirePermission('customer.update');

customersRouter.use(authenticate(), tenantContext);

customersRouter.get('/', read, validate({ query: customerListQuery }), c.list);
customersRouter.post(
  '/',
  requirePermission('customer.create'),
  validate({ body: createCustomerSchema }),
  c.create,
);
// Exports hold personal data for many people: own permission, confirmed email, logged.
customersRouter.get(
  '/export',
  requirePermission('customer.export'),
  requireVerifiedEmail,
  c.exportCsv,
);

customersRouter.get('/:id', read, validate({ params: id }), c.get);
customersRouter.patch(
  '/:id',
  write,
  validate({ params: id, body: updateCustomerSchema }),
  c.update,
);

// The record's audit timeline (spec F4): anyone who can open the customer sees its history.
customersRouter.get(
  '/:id/activity',
  read,
  validate({ params: id, query: timelineQuery }),
  c.activity,
);

// Jobs, quotes, invoices, payments and complaints for this customer (spec §6.3).
customersRouter.get('/:id/history', read, validate({ params: id }), async (req, res) =>
  ok(req, res, await history(req.auth!, (req.valid!.params as { id: string }).id)),
);

customersRouter.get('/:id/sites', read, validate({ params: id }), c.listSites);
customersRouter.post(
  '/:id/sites',
  write,
  validate({ params: id, body: createSiteSchema }),
  c.createSite,
);
customersRouter.patch(
  '/:id/sites/:siteId',
  write,
  validate({ params: siteParams, body: updateSiteSchema }),
  c.updateSite,
);

customersRouter.get('/:id/contacts', read, validate({ params: id }), c.listContacts);
customersRouter.post(
  '/:id/contacts',
  write,
  validate({ params: id, body: createContactSchema }),
  c.createContact,
);
customersRouter.patch(
  '/:id/contacts/:contactId',
  write,
  validate({ params: contactParams, body: updateContactSchema }),
  c.updateContact,
);

customersRouter.get('/:id/notes', read, validate({ params: id }), c.listNotes);
customersRouter.post(
  '/:id/notes',
  write,
  validate({ params: id, body: createNoteSchema }),
  c.createNote,
);

customersRouter.get(
  '/:id/export',
  requirePermission('customer.export'),
  requireVerifiedEmail,
  validate({ params: id }),
  c.exportOne,
);
// Permanent: personal details are removed for good. Needs a confirmed email.
customersRouter.post(
  '/:id/anonymize',
  write,
  requireVerifiedEmail,
  validate({ params: id }),
  c.anonymize,
);
