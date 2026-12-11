import { randomUUID } from 'node:crypto';
import { withTenant, type Prisma, type TenantTx } from '@workproof/db';
import type {
  ChecklistTemplateInput,
  CreateJobTypeInput,
  UpdateJobTypeInput,
} from '@workproof/shared';
import { STARTER_TEMPLATES, starterTemplate } from '@workproof/shared';
import { AppError } from '../../common/errors/app-error';
import { recordActivity } from '../../common/events/activity';
import type { AuthContext } from '../../types/express';

type Ctx = { auth: AuthContext; requestId: string };

function audit(
  tx: TenantTx,
  { auth, requestId }: Ctx,
  e: { entityType: string; entityId: string; action: string; before?: object; after?: object },
) {
  return recordActivity(tx, { tenantId: auth.tenantId, actorId: auth.userId, requestId, ...e });
}

const isUnique = (err: unknown) =>
  typeof err === 'object' && err !== null && (err as { code?: string }).code === 'P2002';

// ---------------------------------------------------------------------------
// Job types (spec §9 template configuration)
// ---------------------------------------------------------------------------

type JobTypeRow = Prisma.JobTypeGetPayload<object>;

function toJobTypeDto(t: JobTypeRow, checklistNames: Map<string, string>) {
  return {
    id: t.id,
    name: t.name,
    description: t.description,
    defaultDurationMinutes: t.defaultDurationMinutes,
    defaultPriority: t.defaultPriority,
    billableDefault: t.billableDefault,
    approvalPolicy: t.approvalPolicy,
    locationCapture: t.locationCapture,
    checklist: t.checklistFamilyId
      ? { familyId: t.checklistFamilyId, name: checklistNames.get(t.checklistFamilyId) ?? null }
      : null,
    requiredEvidence: t.requiredEvidence,
    status: t.status,
  };
}

async function familyNames(tx: TenantTx, familyIds: (string | null)[]) {
  const ids = [...new Set(familyIds.filter((x): x is string => !!x))];
  if (ids.length === 0) return new Map<string, string>();
  const rows = await tx.checklistTemplate.findMany({
    where: { familyId: { in: ids } },
    orderBy: { version: 'desc' },
    select: { familyId: true, name: true },
  });
  const names = new Map<string, string>();
  for (const r of rows) if (!names.has(r.familyId)) names.set(r.familyId, r.name);
  return names;
}

/** The family of any version id, checking it belongs to this company and is in use. */
async function familyOf(tx: TenantTx, templateId: string | null | undefined) {
  if (templateId === undefined) return undefined;
  if (templateId === null) return null;
  const t = await tx.checklistTemplate.findUnique({ where: { id: templateId } });
  if (!t || !t.active) {
    throw new AppError('VALIDATION_ERROR', 'Choose an active checklist.', [
      { field: 'checklistTemplateId', issue: 'checklist_invalid' },
    ]);
  }
  return t.familyId;
}

export function listJobTypes(auth: AuthContext, includeInactive: boolean) {
  return withTenant(auth.tenantId, async (tx) => {
    const rows = await tx.jobType.findMany({
      where: { tenantId: auth.tenantId, ...(includeInactive ? {} : { status: 'ACTIVE' }) },
      orderBy: { name: 'asc' },
    });
    const names = await familyNames(
      tx,
      rows.map((r) => r.checklistFamilyId),
    );
    return rows.map((r) => toJobTypeDto(r, names));
  });
}

export async function createJobType(ctx: Ctx, input: CreateJobTypeInput) {
  try {
    return await withTenant(ctx.auth.tenantId, async (tx) => {
      const { checklistTemplateId, requiredEvidence, ...rest } = input;
      const row = await tx.jobType.create({
        data: {
          tenantId: ctx.auth.tenantId,
          ...rest,
          checklistFamilyId: (await familyOf(tx, checklistTemplateId)) ?? null,
          requiredEvidence: (requiredEvidence ?? []) as Prisma.InputJsonValue,
        },
      });
      await audit(tx, ctx, {
        entityType: 'job_type',
        entityId: row.id,
        action: 'job_type.created',
        after: { name: row.name, approvalPolicy: row.approvalPolicy },
      });
      return toJobTypeDto(row, await familyNames(tx, [row.checklistFamilyId]));
    });
  } catch (err) {
    if (isUnique(err)) {
      throw new AppError('CONFLICT', 'A job type with this name already exists.', [
        { field: 'name', issue: 'taken' },
      ]);
    }
    throw err;
  }
}

export async function updateJobType(ctx: Ctx, id: string, input: UpdateJobTypeInput) {
  try {
    return await withTenant(ctx.auth.tenantId, async (tx) => {
      const existing = await tx.jobType.findUnique({ where: { id } });
      if (!existing) throw AppError.notFound('Job type');
      const { checklistTemplateId, requiredEvidence, ...rest } = input;
      const family = await familyOf(tx, checklistTemplateId);
      const row = await tx.jobType.update({
        where: { id },
        data: {
          ...rest,
          ...(family !== undefined ? { checklistFamilyId: family } : {}),
          ...(requiredEvidence
            ? { requiredEvidence: requiredEvidence as Prisma.InputJsonValue }
            : {}),
        },
      });
      await audit(tx, ctx, {
        entityType: 'job_type',
        entityId: id,
        action: 'job_type.updated',
        after: { fields: Object.keys(input) },
      });
      return toJobTypeDto(row, await familyNames(tx, [row.checklistFamilyId]));
    });
  } catch (err) {
    if (isUnique(err)) {
      throw new AppError('CONFLICT', 'A job type with this name already exists.', [
        { field: 'name', issue: 'taken' },
      ]);
    }
    throw err;
  }
}

// ---------------------------------------------------------------------------
// Checklist templates: versioned, never edited in place
// ---------------------------------------------------------------------------

const withItems = {
  items: { orderBy: { sortOrder: 'asc' } },
} satisfies Prisma.ChecklistTemplateInclude;
type TemplateRow = Prisma.ChecklistTemplateGetPayload<{ include: typeof withItems }>;

function toTemplateDto(t: TemplateRow) {
  return {
    id: t.id,
    familyId: t.familyId,
    name: t.name,
    jobTypeId: t.jobTypeId,
    version: t.version,
    active: t.active,
    createdAt: t.createdAt.toISOString(),
    items: t.items.map((i) => ({
      id: i.id,
      section: i.section,
      label: i.label,
      responseType: i.responseType,
      required: i.required,
      evidenceRequired: i.evidenceRequired,
      options: i.options,
    })),
  };
}

export function listTemplates(auth: AuthContext) {
  return withTenant(auth.tenantId, async (tx) => {
    const rows = await tx.checklistTemplate.findMany({
      where: { tenantId: auth.tenantId, active: true },
      include: withItems,
      orderBy: { name: 'asc' },
    });
    return rows.map(toTemplateDto);
  });
}

export function getTemplate(auth: AuthContext, id: string) {
  return withTenant(auth.tenantId, async (tx) => {
    const t = await tx.checklistTemplate.findUnique({ where: { id }, include: withItems });
    if (!t) throw AppError.notFound('Checklist');
    return toTemplateDto(t);
  });
}

async function assertJobType(tx: TenantTx, jobTypeId: string | null | undefined) {
  if (jobTypeId && !(await tx.jobType.findUnique({ where: { id: jobTypeId } }))) {
    throw AppError.notFound('Job type');
  }
}

function itemRows(tenantId: string, input: ChecklistTemplateInput) {
  return input.items.map((i, n) => ({
    tenantId,
    section: i.section ?? null,
    label: i.label,
    responseType: i.responseType,
    required: i.required,
    evidenceRequired: i.evidenceRequired,
    options: i.responseType === 'SELECT' ? (i.options as Prisma.InputJsonValue) : undefined,
    sortOrder: n,
  }));
}

export function createTemplate(ctx: Ctx, input: ChecklistTemplateInput) {
  return withTenant(ctx.auth.tenantId, async (tx) => {
    await assertJobType(tx, input.jobTypeId);
    const t = await tx.checklistTemplate.create({
      data: {
        tenantId: ctx.auth.tenantId,
        familyId: randomUUID(),
        name: input.name,
        jobTypeId: input.jobTypeId ?? null,
        createdBy: ctx.auth.userId,
        items: { create: itemRows(ctx.auth.tenantId, input) },
      },
      include: withItems,
    });
    await audit(tx, ctx, {
      entityType: 'checklist',
      entityId: t.familyId,
      action: 'checklist.created',
      after: { name: t.name, version: 1, items: t.items.length },
    });
    return toTemplateDto(t);
  });
}

/**
 * "Edit" a checklist: saves the next version and retires the current one. Jobs
 * keep the version they were created with, so their answers always match.
 */
export function saveNewVersion(ctx: Ctx, id: string, input: ChecklistTemplateInput) {
  return withTenant(ctx.auth.tenantId, async (tx) => {
    const current = await tx.checklistTemplate.findUnique({ where: { id } });
    if (!current) throw AppError.notFound('Checklist');
    if (!current.active) {
      throw new AppError(
        'CONFLICT',
        'A newer version of this checklist exists. Open that one to edit it.',
      );
    }
    await assertJobType(tx, input.jobTypeId);
    await tx.checklistTemplate.update({ where: { id }, data: { active: false } });
    const t = await tx.checklistTemplate.create({
      data: {
        tenantId: ctx.auth.tenantId,
        familyId: current.familyId,
        name: input.name,
        jobTypeId: input.jobTypeId ?? null,
        version: current.version + 1,
        createdBy: ctx.auth.userId,
        items: { create: itemRows(ctx.auth.tenantId, input) },
      },
      include: withItems,
    });
    await audit(tx, ctx, {
      entityType: 'checklist',
      entityId: t.familyId,
      action: 'checklist.new_version',
      before: { version: current.version },
      after: { version: t.version, items: t.items.length },
    });
    return toTemplateDto(t);
  });
}

/** Stops a checklist being used for new jobs; jobs that have it keep it. */
export function archiveTemplate(ctx: Ctx, id: string) {
  return withTenant(ctx.auth.tenantId, async (tx) => {
    const t = await tx.checklistTemplate.findUnique({ where: { id } });
    if (!t) throw AppError.notFound('Checklist');
    if (t.active) {
      await tx.checklistTemplate.update({ where: { id }, data: { active: false } });
      await tx.jobType.updateMany({
        where: { checklistFamilyId: t.familyId },
        data: { checklistFamilyId: null },
      });
      await audit(tx, ctx, {
        entityType: 'checklist',
        entityId: t.familyId,
        action: 'checklist.archived',
        after: { version: t.version },
      });
    }
  });
}

// ---------------------------------------------------------------------------
// Industry starter templates (Release 1.1)
// ---------------------------------------------------------------------------

/** The starter templates, with whether this company already has one by that name. */
export async function listStarters(auth: AuthContext) {
  const names = await withTenant(auth.tenantId, (tx) =>
    tx.jobType.findMany({ select: { name: true } }),
  );
  const taken = new Set(names.map((n) => n.name.toLowerCase()));
  return STARTER_TEMPLATES.map((t) => ({
    key: t.key,
    category: t.category,
    name: t.name,
    description: t.description,
    defaultDurationMinutes: t.defaultDurationMinutes,
    requiredEvidence: t.requiredEvidence,
    checklistItems: t.checklist.length,
    added: taken.has(t.name.toLowerCase()),
  }));
}

/** Adds a starter as the company's own job type with its checklist. */
export async function addStarter(ctx: Ctx, key: string) {
  const t = starterTemplate(key);
  if (!t) throw AppError.notFound('Template');
  const type = await createJobType(ctx, {
    name: t.name,
    description: t.description,
    defaultDurationMinutes: t.defaultDurationMinutes,
    requiredEvidence: t.requiredEvidence,
  });
  const checklist = await createTemplate(ctx, {
    name: t.name,
    jobTypeId: type.id,
    items: t.checklist.map((i) => ({
      section: i.section ?? null,
      label: i.label,
      responseType: i.responseType ?? 'CHECKBOX',
      required: i.required ?? true,
      evidenceRequired: i.evidenceRequired ?? false,
      options: i.options,
    })),
  });
  return updateJobType(ctx, type.id, { checklistTemplateId: checklist.id });
}
