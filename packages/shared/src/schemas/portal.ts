import { z } from 'zod';
import { emailSchema } from './auth';

/**
 * Customer portal (spec §5, F11): customer contacts sign in and see only their
 * own company's records with this business: jobs, approvals, quotes, invoices,
 * payments, and the requests they send.
 */

/** POST /customers/:id/portal-accounts: invite a customer contact to the portal. */
export const portalInviteSchema = z.object({
  email: emailSchema,
  name: z.string().trim().min(1, 'required').max(120),
});
export type PortalInviteInput = z.infer<typeof portalInviteSchema>;

export const CUSTOMER_REQUEST_KINDS = ['SERVICE', 'SUPPORT'] as const;
export const CUSTOMER_REQUEST_STATUSES = ['OPEN', 'CLOSED', 'DECLINED'] as const;
export type CustomerRequestStatus = (typeof CUSTOMER_REQUEST_STATUSES)[number];

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'date_invalid');

/** POST /portal/requests: a service request or support message from the customer. */
export const customerRequestSchema = z.object({
  kind: z.enum(CUSTOMER_REQUEST_KINDS),
  subject: z.string().trim().min(3, 'too_short').max(160),
  details: z.string().trim().min(3, 'too_short').max(4000),
  siteId: z.string().uuid().nullable().optional(),
  preferredDate: isoDate.nullable().optional(),
});
export type CustomerRequestInput = z.infer<typeof customerRequestSchema>;

/** PATCH /customer-requests/:id: the company replies, then closes or declines it. */
export const customerRequestReplySchema = z.object({
  status: z.enum(CUSTOMER_REQUEST_STATUSES),
  response: z.string().trim().max(2000).nullable().optional(),
});
export type CustomerRequestReplyInput = z.infer<typeof customerRequestReplySchema>;

export const customerRequestListQuery = z.object({
  status: z.enum(CUSTOMER_REQUEST_STATUSES).optional(),
});

/** POST /portal/quotes/:id/accept|reject: the customer's answer to a sent quote. */
export const portalQuoteDecisionSchema = z.object({
  note: z.string().trim().max(1000).nullable().optional(),
});

/** POST /scheduling/time-off: a period a member is not available for work (spec §6.5). */
export const timeOffSchema = z
  .object({
    userId: z.string().uuid(),
    startsOn: isoDate,
    endsOn: isoDate,
    reason: z.string().trim().max(200).nullable().optional(),
  })
  .refine((d) => d.endsOn >= d.startsOn, { path: ['endsOn'], message: 'end_before_start' });
export type TimeOffInput = z.infer<typeof timeOffSchema>;

export const timeOffListQuery = z.object({
  from: isoDate.optional(),
  to: isoDate.optional(),
  userId: z.string().uuid().optional(),
});
