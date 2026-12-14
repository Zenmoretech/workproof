import { Router } from 'express';
import { approvalsRouter } from './modules/approvals/approvals.routes';
import { automationsRouter } from './modules/automation/automation.routes';
import { calendarFeedsRouter } from './modules/calendar-feed/calendar-feed.routes';
import { payRouter } from './modules/online-payments/online-payments.routes';
import { customFieldsRouter } from './modules/custom-fields/custom-fields.routes';
import { expensesRouter } from './modules/expenses/expenses.routes';
import { integrationsRouter } from './modules/integrations/integrations.routes';
import { invoicesRouter, taxRatesRouter } from './modules/invoices/invoices.routes';
import { aiRouter } from './modules/ai/ai.routes';
import { adminRouter } from './modules/platform/platform.routes';
import {
  customerRequestsRouter,
  portalInvitationsRouter,
  portalRouter,
} from './modules/portal/portal.routes';
import { projectsRouter } from './modules/projects/projects.routes';
import { quotesRouter } from './modules/quotes/quotes.routes';
import { recurringRouter } from './modules/recurring/recurring.routes';
import { reportsRouter } from './modules/reports/reports.routes';
import { activityRouter } from './modules/audit/audit.routes';
import { authRouter } from './modules/auth/auth.routes';
import { checklistsRouter, jobTypesRouter } from './modules/checklists/checklists.routes';
import { evidenceLibraryRouter } from './modules/evidence/library.routes';
import { storageRouter } from './modules/evidence/storage.routes';
import { jobsRouter } from './modules/jobs/jobs.routes';
import { notificationsRouter } from './modules/notifications/notifications.routes';
import { eventsRouter } from './modules/events/events';
import { schedulingRouter } from './modules/scheduling/scheduling.routes';
import { timeRouter } from './modules/time/time.routes';
import { branchesRouter } from './modules/branches/branches.routes';
import { customersRouter } from './modules/customers/customers.routes';
import { healthRouter } from './modules/health/health.routes';
import { permissionsRouter, rolesRouter } from './modules/roles/roles.routes';
import { companyRouter } from './modules/tenants/tenants.routes';
import { invitationsRouter, usersRouter } from './modules/users/users.routes';

/**
 * Every module router and the path it is mounted at under /api/v1.
 * Add each module here as its feature is built (F1 auth, tenants, branches, ...),
 * and document its endpoints in docs/openapi.yaml: a test fails if you forget.
 */
export const MOUNTED: Readonly<Record<string, Router>> = {
  '/health': healthRouter,
  '/auth': authRouter,
  '/invitations': invitationsRouter,
  '/company': companyRouter,
  '/branches': branchesRouter,
  '/users': usersRouter,
  '/roles': rolesRouter,
  '/permissions': permissionsRouter,
  '/customers': customersRouter,
  '/activity': activityRouter,
  '/jobs': jobsRouter,
  '/job-types': jobTypesRouter,
  '/checklists': checklistsRouter,
  '/scheduling': schedulingRouter,
  '/notifications': notificationsRouter,
  '/storage': storageRouter,
  '/evidence': evidenceLibraryRouter,
  '/projects': projectsRouter,
  '/recurring-jobs': recurringRouter,
  '/events': eventsRouter,
  '/time': timeRouter,
  '/approvals': approvalsRouter,
  '/quotes': quotesRouter,
  '/invoices': invoicesRouter,
  '/tax-rates': taxRatesRouter,
  '/expenses': expensesRouter,
  '/reports': reportsRouter,
  '/integrations': integrationsRouter,
  '/ai': aiRouter,
  '/admin': adminRouter,
  '/portal': portalRouter,
  '/portal-invitations': portalInvitationsRouter,
  '/customer-requests': customerRequestsRouter,
  '/custom-fields': customFieldsRouter,
  '/automations': automationsRouter,
  '/pay': payRouter,
  '/calendar-feeds': calendarFeedsRouter,
};

export const apiRouter = Router();

for (const [path, router] of Object.entries(MOUNTED)) apiRouter.use(path, router);
