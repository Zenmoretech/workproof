import { z } from 'zod';

/**
 * Custom fields (spec §9 configuration model): a company adds its own fields to
 * jobs and customers. Only these five types exist; there are no formulas or
 * scripts, so a field can never run code.
 */
export const CUSTOM_FIELD_ENTITIES = ['JOB', 'CUSTOMER'] as const;
export type CustomFieldEntity = (typeof CUSTOM_FIELD_ENTITIES)[number];

export const CUSTOM_FIELD_TYPES = ['TEXT', 'NUMBER', 'DATE', 'SELECT', 'BOOLEAN'] as const;
export type CustomFieldType = (typeof CUSTOM_FIELD_TYPES)[number];

/** At most this many active fields per record type, so forms stay usable. */
export const MAX_CUSTOM_FIELDS = 30;

export const CUSTOM_FIELD_KEY = /^[a-z][a-z0-9_]{0,39}$/;

/** Makes a stable key from a label: "Meter reading (kWh)" -> "meter_reading_kwh". */
export function customFieldKey(label: string): string {
  const key = label
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 40);
  return /^[a-z]/.test(key) ? key : `field_${key}`.slice(0, 40).replace(/_+$/, '');
}

const options = z.array(z.string().trim().min(1).max(60)).max(30);

export const customFieldCreateSchema = z
  .object({
    entity: z.enum(CUSTOM_FIELD_ENTITIES),
    label: z.string().trim().min(1).max(80),
    key: z.string().regex(CUSTOM_FIELD_KEY).optional(),
    fieldType: z.enum(CUSTOM_FIELD_TYPES),
    options: options.default([]),
    required: z.boolean().default(false),
    helpText: z.string().trim().max(200).nullish(),
  })
  .refine((f) => f.fieldType !== 'SELECT' || f.options.length > 0, {
    message: 'Add at least one choice',
    path: ['options'],
  })
  .refine((f) => new Set(f.options).size === f.options.length, {
    message: 'Choices must be different from each other',
    path: ['options'],
  });
export type CustomFieldCreateInput = z.infer<typeof customFieldCreateSchema>;

/** The type and key never change: stored answers stay meaningful. */
export const customFieldUpdateSchema = z
  .object({
    label: z.string().trim().min(1).max(80),
    options,
    required: z.boolean(),
    helpText: z.string().trim().max(200).nullable(),
    sortOrder: z.number().int().min(0).max(1000),
    archived: z.boolean(),
  })
  .partial()
  .refine((f) => !f.options || new Set(f.options).size === f.options.length, {
    message: 'Choices must be different from each other',
    path: ['options'],
  });
export type CustomFieldUpdateInput = z.infer<typeof customFieldUpdateSchema>;

export const customFieldListQuery = z.object({
  entity: z.enum(CUSTOM_FIELD_ENTITIES).optional(),
  includeArchived: z.enum(['true', 'false']).optional(),
});

/**
 * Answers sent with a job or customer: { key: value }. A value is text (also
 * used for dates as YYYY-MM-DD and for select choices), a number, true/false or
 * null to clear it. The API checks each against the company's field list.
 */
export const customFieldValuesSchema = z
  .record(
    z.string().regex(CUSTOM_FIELD_KEY),
    z.union([z.string().max(2000), z.number().finite(), z.boolean(), z.null()]),
  )
  .refine((v) => Object.keys(v).length <= 60, { message: 'Too many fields' });
export type CustomFieldValues = z.infer<typeof customFieldValuesSchema>;
