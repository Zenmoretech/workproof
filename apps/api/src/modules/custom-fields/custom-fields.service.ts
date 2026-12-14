import { withTenant, type Prisma, type TenantTx } from '@workproof/db';
import {
  MAX_CUSTOM_FIELDS,
  customFieldKey,
  type CustomFieldCreateInput,
  type CustomFieldEntity,
  type CustomFieldUpdateInput,
  type CustomFieldValues,
} from '@workproof/shared';
import { AppError, type ErrorDetail } from '../../common/errors/app-error';
import { recordActivity } from '../../common/events/activity';
import type { AuthContext } from '../../types/express';

type Ctx = { auth: AuthContext; requestId: string };
type FieldRow = Prisma.CustomFieldGetPayload<object>;

export function toFieldDto(f: FieldRow) {
  return {
    id: f.id,
    entity: f.entity,
    key: f.key,
    label: f.label,
    fieldType: f.fieldType,
    options: f.options as string[],
    required: f.required,
    helpText: f.helpText,
    sortOrder: f.sortOrder,
    archived: f.archivedAt !== null,
  };
}
export type CustomFieldDto = ReturnType<typeof toFieldDto>;

const isUnique = (err: unknown) =>
  typeof err === 'object' && err !== null && (err as { code?: string }).code === 'P2002';

/** The company's fields, in form order. Everyone in the company may read them. */
export function list(
  auth: AuthContext,
  q: { entity?: CustomFieldEntity; includeArchived?: string },
) {
  return withTenant(auth.tenantId, async (tx) =>
    (
      await tx.customField.findMany({
        where: {
          ...(q.entity ? { entity: q.entity } : {}),
          ...(q.includeArchived === 'true' ? {} : { archivedAt: null }),
        },
        orderBy: [{ entity: 'asc' }, { sortOrder: 'asc' }, { createdAt: 'asc' }],
      })
    ).map(toFieldDto),
  );
}

async function assertRoom(tx: TenantTx, entity: CustomFieldEntity) {
  const active = await tx.customField.count({ where: { entity, archivedAt: null } });
  if (active >= MAX_CUSTOM_FIELDS) {
    throw new AppError(
      'CONFLICT',
      `A record type can have up to ${MAX_CUSTOM_FIELDS} fields. Archive one first.`,
    );
  }
}

export function create(ctx: Ctx, input: CustomFieldCreateInput) {
  const { auth } = ctx;
  return withTenant(auth.tenantId, async (tx) => {
    await assertRoom(tx, input.entity);
    const last = await tx.customField.findFirst({
      where: { entity: input.entity },
      orderBy: { sortOrder: 'desc' },
      select: { sortOrder: true },
    });
    const base = input.key ?? customFieldKey(input.label);
    // An automatic key that is taken gets a number; a chosen key must be free.
    const candidates = input.key
      ? [base]
      : [base, ...Array.from({ length: 8 }, (_, i) => `${base.slice(0, 37)}_${i + 2}`)];
    const taken = new Set(
      (
        await tx.customField.findMany({
          where: { entity: input.entity, key: { in: candidates } },
          select: { key: true },
        })
      ).map((f) => f.key),
    );
    const key = candidates.find((k) => !taken.has(k));
    if (!key) {
      throw new AppError('CONFLICT', 'A field with this name already exists.', [
        { field: 'key', issue: 'taken' },
      ]);
    }
    let row: FieldRow;
    try {
      row = await tx.customField.create({
        data: {
          tenantId: auth.tenantId,
          entity: input.entity,
          key,
          label: input.label,
          fieldType: input.fieldType,
          options: input.fieldType === 'SELECT' ? input.options : [],
          required: input.required,
          helpText: input.helpText ?? null,
          sortOrder: (last?.sortOrder ?? -1) + 1,
        },
      });
    } catch (err) {
      if (isUnique(err)) {
        throw new AppError('CONFLICT', 'A field with this name already exists.', [
          { field: 'key', issue: 'taken' },
        ]);
      }
      throw err;
    }
    await recordActivity(tx, {
      tenantId: auth.tenantId,
      actorId: auth.userId,
      entityType: 'custom_field',
      entityId: row.id,
      action: 'custom_field.created',
      after: { entity: row.entity, key: row.key, label: row.label, fieldType: row.fieldType },
      requestId: ctx.requestId,
    });
    return toFieldDto(row);
  });
}

export function update(ctx: Ctx, id: string, input: CustomFieldUpdateInput) {
  const { auth } = ctx;
  return withTenant(auth.tenantId, async (tx) => {
    const f = await tx.customField.findUnique({ where: { id } });
    if (!f) throw AppError.notFound('Field');
    if (input.archived === false && f.archivedAt) await assertRoom(tx, f.entity);
    if (input.options && f.fieldType === 'SELECT' && input.options.length === 0) {
      throw new AppError('VALIDATION_ERROR', 'Add at least one choice.', [
        { field: 'options', issue: 'required' },
      ]);
    }
    const data: Prisma.CustomFieldUpdateInput = {
      ...(input.label !== undefined ? { label: input.label } : {}),
      ...(input.options !== undefined && f.fieldType === 'SELECT'
        ? { options: input.options }
        : {}),
      ...(input.required !== undefined ? { required: input.required } : {}),
      ...(input.helpText !== undefined ? { helpText: input.helpText } : {}),
      ...(input.sortOrder !== undefined ? { sortOrder: input.sortOrder } : {}),
      ...(input.archived !== undefined
        ? { archivedAt: input.archived ? (f.archivedAt ?? new Date()) : null }
        : {}),
    };
    const row = await tx.customField.update({ where: { id }, data });
    await recordActivity(tx, {
      tenantId: auth.tenantId,
      actorId: auth.userId,
      entityType: 'custom_field',
      entityId: id,
      action:
        input.archived === true && !f.archivedAt
          ? 'custom_field.archived'
          : input.archived === false && f.archivedAt
            ? 'custom_field.restored'
            : 'custom_field.updated',
      metadata: { fields: Object.keys(input) },
      requestId: ctx.requestId,
    });
    return toFieldDto(row);
  });
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const validDate = (v: string) =>
  DATE.test(v) &&
  !Number.isNaN(Date.parse(`${v}T00:00:00Z`)) &&
  new Date(`${v}T00:00:00Z`).toISOString().startsWith(v);

/**
 * Checks answers against the company's fields and returns the record's new
 * answers: the current ones with these merged in (null or "" clears one).
 * `requireAll` makes every required field need an answer (forms filled in by a
 * person); automatic work such as service plan visits skips that check.
 */
export async function checkValues(
  tx: TenantTx,
  entity: CustomFieldEntity,
  values: CustomFieldValues | undefined,
  current: unknown,
  opts: { requireAll: boolean },
): Promise<Prisma.InputJsonObject> {
  const before = (current && typeof current === 'object' ? current : {}) as Record<string, unknown>;
  if (values === undefined && !opts.requireAll) return before as Prisma.InputJsonObject;
  const defs = await tx.customField.findMany({ where: { entity } });
  if (defs.length === 0 && (!values || Object.keys(values).length === 0)) {
    return before as Prisma.InputJsonObject;
  }
  const byKey = new Map(defs.map((d) => [d.key, d]));
  const problems: ErrorDetail[] = [];
  const next: Record<string, unknown> = { ...before };

  for (const [key, raw] of Object.entries(values ?? {})) {
    const def = byKey.get(key);
    const field = `customFields.${key}`;
    if (!def) {
      problems.push({ field, issue: 'unknown_field' });
      continue;
    }
    const value = typeof raw === 'string' ? raw.trim() : raw;
    if (value === null || value === '') {
      delete next[key];
      continue;
    }
    if (def.archivedAt) {
      problems.push({ field, issue: 'field_archived' });
      continue;
    }
    switch (def.fieldType) {
      case 'TEXT':
        if (typeof value !== 'string') problems.push({ field, issue: 'not_text' });
        else next[key] = value;
        break;
      case 'NUMBER':
        if (typeof value !== 'number') problems.push({ field, issue: 'not_number' });
        else next[key] = value;
        break;
      case 'DATE':
        if (typeof value !== 'string' || !validDate(value)) {
          problems.push({ field, issue: 'not_date' });
        } else next[key] = value;
        break;
      case 'SELECT':
        if (typeof value !== 'string' || !(def.options as string[]).includes(value)) {
          problems.push({ field, issue: 'not_a_choice' });
        } else next[key] = value;
        break;
      case 'BOOLEAN':
        if (typeof value !== 'boolean') problems.push({ field, issue: 'not_yes_no' });
        else next[key] = value;
        break;
    }
  }

  if (opts.requireAll) {
    for (const d of defs) {
      // A yes/no field is always answered: unticked means "no".
      if (!d.required || d.archivedAt || d.fieldType === 'BOOLEAN') continue;
      if (next[d.key] === undefined && !problems.some((p) => p.field === `customFields.${d.key}`)) {
        problems.push({ field: `customFields.${d.key}`, issue: 'required' });
      }
    }
  }

  if (problems.length) {
    throw new AppError('VALIDATION_ERROR', 'Check the extra fields.', problems);
  }
  return next as Prisma.InputJsonObject;
}
