import { z } from 'zod';
import { customFieldValuesSchema } from './custom-field';

/** F3 customer CRM request shapes (spec §6.3). */

export const CUSTOMER_TYPES = ['INDIVIDUAL', 'BUSINESS'] as const;
export const CONTACT_CHANNELS = ['EMAIL', 'PHONE', 'SMS', 'WHATSAPP'] as const;

const optionalText = (max: number) => z.string().trim().max(max).nullable().optional();
const email = z.string().trim().toLowerCase().email('email_invalid').max(254);
/** Digits, spaces, + ( ) - only; country formats vary too much for more. */
const phone = z
  .string()
  .trim()
  .regex(/^\+?[0-9 ()-]{6,24}$/, 'phone_invalid');

export const createCustomerSchema = z.object({
  customerType: z.enum(CUSTOMER_TYPES),
  name: z.string().trim().min(1, 'required').max(160),
  email: email.nullable().optional(),
  phone: phone.nullable().optional(),
  billingAddress: optionalText(500),
  preferredChannel: z.enum(CONTACT_CHANNELS).nullable().optional(),
  /** Answers to the company's own customer fields (spec §9). */
  customFields: customFieldValuesSchema.optional(),
});
export type CreateCustomerInput = z.infer<typeof createCustomerSchema>;

export const updateCustomerSchema = createCustomerSchema
  .extend({ status: z.enum(['ACTIVE', 'INACTIVE']) })
  .partial()
  .refine((v) => Object.keys(v).length > 0, 'nothing_to_update');
export type UpdateCustomerInput = z.infer<typeof updateCustomerSchema>;

export const customerListQuery = z.object({
  q: z.string().trim().max(100).optional(),
  status: z.enum(['ACTIVE', 'INACTIVE']).optional(),
  type: z.enum(CUSTOMER_TYPES).optional(),
  cursor: z.string().max(200).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(25),
});

const latitude = z.coerce.number().min(-90).max(90);
const longitude = z.coerce.number().min(-180).max(180);

export const createSiteSchema = z
  .object({
    label: z.string().trim().min(1, 'required').max(120),
    address: z.string().trim().min(1, 'required').max(500),
    latitude: latitude.nullable().optional(),
    longitude: longitude.nullable().optional(),
    accessNotes: optionalText(1000),
  })
  .refine((s) => (s.latitude == null) === (s.longitude == null), {
    path: ['longitude'],
    message: 'coordinates_pair',
  });
export type CreateSiteInput = z.infer<typeof createSiteSchema>;

export const updateSiteSchema = z
  .object({
    label: z.string().trim().min(1, 'required').max(120),
    address: z.string().trim().min(1, 'required').max(500),
    latitude: latitude.nullable(),
    longitude: longitude.nullable(),
    accessNotes: z.string().trim().max(1000).nullable(),
    status: z.enum(['ACTIVE', 'INACTIVE']),
  })
  .partial()
  .refine((v) => Object.keys(v).length > 0, 'nothing_to_update');
export type UpdateSiteInput = z.infer<typeof updateSiteSchema>;

export const createContactSchema = z.object({
  name: z.string().trim().min(1, 'required').max(120),
  email: email.nullable().optional(),
  phone: phone.nullable().optional(),
  jobTitle: optionalText(120),
  isPrimary: z.boolean().optional(),
});
export type CreateContactInput = z.infer<typeof createContactSchema>;

export const updateContactSchema = createContactSchema
  .partial()
  .refine((v) => Object.keys(v).length > 0, 'nothing_to_update');
export type UpdateContactInput = z.infer<typeof updateContactSchema>;

export const createNoteSchema = z.object({
  body: z.string().trim().min(1, 'required').max(4000),
});
